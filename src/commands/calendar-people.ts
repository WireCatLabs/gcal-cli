import { isCliError } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import type { QueryRegistry } from "@wirecat/cli-base/query"
import {
  answerEntity,
  askBeforeWrite,
  baseContext,
  type CalendarRun,
  calendarIn,
  environmentOf,
  inCommandRun,
  itemOf,
  listOf,
  outputFor,
  queryTerms,
  REMOTE_READ,
  REMOTE_WRITE,
  renderAnswer,
  termField,
  withQuery,
} from "@wirecat/cli-core"
import { Command } from "commander"
import * as v from "valibot"
import { configuration } from "../config.js"
import { IDENTITY } from "../identity.js"
import { type Access, emailOf } from "../sharing.js"
import type { GcalEnvironment } from "./session.js"
import { inWords, signInWords, wordedApi } from "./words.js"

type Open = (command: Command, options: { readOnly: boolean }) => Promise<CalendarRun>

const CALENDAR = "primary for your own, or the calendar's id, Google's id or its title, as calendars list prints them"

/** `primary` as typed; a calendar in the store by `calendarIn`; another Google id as typed, for one not stored yet. */
const googleIdOf = async (command: Command, open: Open, reference: string): Promise<string> => {
  const text = reference.trim()
  if (text === "primary") return text
  const run = await open(command, { readOnly: true })
  try {
    return (await calendarIn(run.store, run.accountId, text)).externalId
  } catch (error) {
    if (isCliError(error) && error.code === "not_found" && !/^\d+$/u.test(text)) return text
    throw error
  } finally {
    await run.close?.()
  }
}
const EMAIL = "the person's email address"

const ACCESS = v.strictObject({ type: v.string(), who: v.nullable(v.string()), role: v.string() })
const CHANGE = v.strictObject({ ...ACCESS.entries, calendar: v.string(), changed: v.boolean() })

const ACCESS_QUERY = {
  entity: "calendar_access",
  backend: "native",
  fields: [
    // Google's own role names, in its camel case, which an enum's lower-case values cannot hold.
    termField("role", "kw", "role:freeBusyReader"),
    termField("type", "enum", "type:user", { values: ["default", "user", "group", "domain"] }),
  ],
} as const satisfies QueryRegistry

/** The profile's Google client for sharing; the scope check runs before any question or request. */
const openSharing = async (command: Command, method: string) => {
  const { settings, env, keyring } = baseContext(command, configuration.resolveSettings)
  const { profile } = settings
  const { fetch, signal } = environmentOf<GcalEnvironment>(command)
  const [{ apiAccess }, { googleApi, refuseMissingScope }, { sharingApi, SHARING }] = await Promise.all([
    import("../session.js"),
    import("../google-api.js"),
    import("../sharing.js"),
  ])
  const access = apiAccess({ env, profile, signInCommand: signInWords(profile), keyring, fetch, signal })
  try {
    refuseMissingScope(method, access.scopes(), SHARING)
  } catch (error) {
    throw inWords(error, profile)
  }
  return sharingApi(wordedApi(googleApi(access, SHARING), profile))
}

const example = (command: Command, line: string) =>
  annotate(command, { examples: [`${IDENTITY.command} personal calendars people ${line}`] })

const listCommand = (open: Open) =>
  withQuery(
    answerEntity(
      example(
        annotate(new Command("list"), { effects: REMOTE_READ, offline: false })
          .description("list who can see this calendar and how much, as Google has it")
          .argument("<calendar>", CALENDAR),
        "list primary role:freeBusyReader --json",
      ),
      "calendar_access",
      ACCESS,
    ),
    ACCESS_QUERY,
  ).action(async (ref: string, words: string[], _opts, command: Command) => {
    const calendar = await googleIdOf(command, open, ref)
    const terms = [...queryTerms(words, ACCESS_QUERY, "calendars people list")]
    const found = await inCommandRun(command, async () =>
      (await openSharing(command, "calendar.acl.list")).list(calendar),
    )
    const items = found.filter((item) => terms.every(([field, value]) => item[field as keyof Access] === value))
    renderAnswer(command, outputFor(command), listOf("", { items, limit: Math.max(1, items.length), has_more: false }))
  })

const WRITES = [
  ["add", "calendar.acl.insert", "share this calendar's free/busy times with a person, never its events' details"],
  ["remove", "calendar.acl.delete", "stop sharing this calendar's free/busy times with a person"],
] as const

const writeCommand = (open: Open, [verb, method, description]: (typeof WRITES)[number]) =>
  answerEntity(
    example(
      annotate(new Command(verb), { effects: REMOTE_WRITE, offline: false })
        .description(description)
        .argument("<calendar>", CALENDAR)
        .argument("<email>", EMAIL),
      `${verb} primary anna@example.com --json`,
    ),
    "calendar_access",
    CHANGE,
  ).action(async (ref: string, address: string, _opts, command: Command) => {
    const email = emailOf(address)
    const calendar = await googleIdOf(command, open, ref)
    const sharing = await openSharing(command, method)
    await askBeforeWrite(command)
    const done = await inCommandRun(command, () =>
      verb === "add" ? sharing.add(calendar, email) : sharing.remove(calendar, email),
    )
    renderAnswer(command, outputFor(command), itemOf({ calendar, ...done }))
  })

/**
 * `calendars people`: who can see a calendar, and the free/busy sharing gcal adds and removes. Another person sees
 * when the owner is busy, never what the events are, and the writes are denied until the owner allows them.
 */
export const calendarPeopleCommand = (open: Open): Command => {
  const people = annotate(new Command("people").description("who can see a calendar"), { effects: REMOTE_READ })
  people.addCommand(listCommand(open))
  for (const write of WRITES) people.addCommand(writeCommand(open, write))
  return people
}
