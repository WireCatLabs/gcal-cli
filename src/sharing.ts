import { CliError } from "@wirecat/cli-base"
import { googlePages } from "@wirecat/cli-core"
import type { ApiContract } from "./api-contract.js"
import { operations } from "./generated/sharing/manifest.js"
import { metadata } from "./generated/sharing/metadata.js"
import * as schema from "./generated/sharing/schemas.js"
import type { CalendarAcl, CalendarAclRule } from "./generated/sharing/types.js"
import { answerOf, type GoogleApi } from "./google-api.js"

export const SHARING: ApiContract = {
  name: "Google Calendar",
  operations,
  schemas: schema.schemas,
  services: metadata.services,
  scopes: metadata.scopes,
  errorsGuide: "https://developers.google.com/workspace/calendar/api/guides/errors",
}

/**
 * The only role gcal grants: when someone is busy or free, never an event's title or details
 * (https://developers.google.com/workspace/calendar/api/v3/reference/acl). Every other role is changed in Google
 * Calendar itself.
 */
export const FREE_BUSY = "freeBusyReader"

/** The largest page `acl.list` takes (spec/google/calendar.json). */
const LARGEST_PAGE = 250

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

export const emailOf = (text: string): string => {
  const email = text.trim()
  if (!EMAIL.test(email))
    throw new CliError("validation_error", `${text} is not an email address; name the person by their email`, {
      reason: "sharing.bad-email",
    })
  return email
}

/**
 * `calendars list` prints gcal's own number before Google's id. Google would answer a number with not found, so gcal
 * names the field to use instead until cli-core exports the resolver `calendars sync` uses.
 */
export const calendarIdOf = (text: string): string => {
  if (!/^\d+$/u.test(text.trim())) return text.trim()
  throw new CliError(
    "validation_error",
    `${text} is gcal's own number for the calendar; pass Google's id instead: primary, or the calendar's external_id ` +
      "from calendars list --json",
    { reason: "sharing.store-calendar" },
  )
}

/** One person's access, as gcal shows it: a group or a domain keeps its own type. */
export interface Access {
  type: string
  who: string | null
  role: string
}

const accessOf = (rule: CalendarAclRule): Access => ({
  type: rule.scope?.type ?? "default",
  who: rule.scope?.value ?? null,
  role: rule.role ?? "none",
})

/**
 * Google's rule ids are not documented, so a person is found by the scope their rule names, and the rule's own id is
 * what a removal sends.
 */
const ruleOf = (rules: readonly CalendarAclRule[], email: string) =>
  rules.find(({ scope }) => scope?.type === "user" && scope.value?.toLowerCase() === email.toLowerCase())

const otherRole = (email: string, role: string | undefined) =>
  new CliError(
    "validation_error",
    `${email} already has ${role ?? "another"} access to this calendar; gcal shares and unshares free/busy times ` +
      "only, so change this in Google Calendar's sharing settings",
    { reason: "sharing.other-role", role: role ?? null },
  )

/** Who can see a calendar, and the free/busy sharing gcal adds and removes. */
export const sharingApi = (api: GoogleApi) => {
  const rules = (calendarId: string) =>
    googlePages<CalendarAclRule>("sharing rules", async (pageToken) => {
      const listed = answerOf<CalendarAcl>(
        schema.CalendarAcl,
        await api.call("calendar.acl.list", { calendarId, maxResults: LARGEST_PAGE, pageToken }),
        SHARING,
      )
      return { items: listed.items, nextPageToken: listed.nextPageToken ?? null }
    })

  return {
    list: async (calendarId: string): Promise<Access[]> => (await rules(calendarId)).map(accessOf),
    /** Free/busy for one person. Someone who already sees more keeps it: gcal never lowers or raises a role. */
    add: async (calendarId: string, email: string): Promise<Access & { changed: boolean }> => {
      const held = ruleOf(await rules(calendarId), email)
      if (held && held.role !== FREE_BUSY) throw otherRole(email, held.role)
      if (held) return { ...accessOf(held), changed: false }
      const body = { role: FREE_BUSY, scope: { type: "user", value: email } }
      // Google mails the person by default; said here so a later default cannot change it unseen.
      const made = await api.call("calendar.acl.insert", { calendarId, sendNotifications: true }, body)
      return { ...accessOf(answerOf<CalendarAclRule>(schema.CalendarAclRule, made, SHARING)), changed: true }
    },
    /** Only the free/busy gcal could have given; any other role stays for Google Calendar to change. */
    remove: async (calendarId: string, email: string): Promise<Access & { changed: boolean }> => {
      const held = ruleOf(await rules(calendarId), email)
      if (!held) return { type: "user", who: email, role: "none", changed: false }
      if (held.role !== FREE_BUSY) throw otherRole(email, held.role)
      if (!held.id) throw new CliError("invalid_response", "Google Calendar's sharing rule has no id")
      await api.call("calendar.acl.delete", { calendarId, ruleId: held.id })
      return { type: "user", who: email, role: "none", changed: true }
    },
  }
}
