import { CliError } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { timezoneOf } from "@wirecat/cli-base/query"
import {
  addCalendarCommands,
  baseContext,
  type CalendarRun,
  environmentOf,
  type GlobalFlags,
  levelFor,
  type MessageStore,
  NO_EFFECTS,
} from "@wirecat/cli-core"
import { Command } from "commander"
import { configuration, permissions, writeKeys } from "../config.js"
import { IDENTITY } from "../identity.js"
import { CONFERENCES } from "../meet/ids.js"
import { calendarPeopleCommand } from "./calendar-people.js"
import { type StoreRows, storeFor } from "./open-store.js"
import type { GcalEnvironment } from "./session.js"
import { OWNER_RUNS, signInWords, wordedApi } from "./words.js"

type AccountKey = { provider: string; account: string }
type ProfileRow = [profile: string, key: AccountKey]

/** The own account's id when every profile already points at its account in the store; nothing is written. */
const storedId = async (store: MessageStore, rows: [ProfileRow, ...ProfileRow[]]) => {
  const profiles = (await store.accounts.profiles())[IDENTITY.command] ?? {}
  const current = rows.every(([name, key]) => {
    const saved = profiles[name]
    return saved?.provider === key.provider && saved.account === key.account
  })
  return current ? (await store.accounts.storedAccount(rows[0][1])).id : undefined
}

/** The account and profile rows, the own profile's first. */
const profileRows = (rows: [ProfileRow, ...ProfileRow[]]): StoreRows => ({
  stored: async (store, locked) => {
    const saved = (some: [ProfileRow, ...ProfileRow[]]) =>
      storedId(store, some).catch(() => {
        // An account without an id has no rows to open; opening for a write is what reports a store that fails.
        return undefined
      })
    // The lock writes no rows, so a profile never opened stays out of `--source` rather than hiding the own events.
    return (await saved(rows)) ?? (locked ? await saved([rows[0]]) : undefined)
  },
  save: async (store) => {
    const save = async ([name, key]: ProfileRow) => {
      const id = await store.accounts.saveAccount(key, { name: null })
      await store.accounts.saveProfile(IDENTITY.command, name, key)
      return id
    }
    const [own, ...others] = rows
    const accountId = await save(own)
    for (const other of others) await save(other)
    return accountId
  },
})

/** The selected profile's Google calendar for one command; cli-core closes it before the answer prints. */
const openProfile = async (command: Command, { readOnly }: { readOnly: boolean }): Promise<CalendarRun> => {
  const environment = environmentOf<GcalEnvironment>(command)
  const env = environment.env ?? process.env
  const flags = command.optsWithGlobals<GlobalFlags>()
  const { profile, configuredProfiles } = configuration.resolveSettings(flags, { env })
  const [
    { apiAccess, savedAccount, signedInAccounts },
    { openGcalStore, PROVIDER },
    { googleApi },
    { googleCalendarSource },
    { googleCalendarWriter },
    { icsFeeds },
    { feedRegistry },
  ] = await Promise.all([
    import("../session.js"),
    import("../store.js"),
    import("../google-api.js"),
    import("../calendar-source.js"),
    import("../calendar-writer.js"),
    import("@wirecat/cli-core"),
    import("../feeds.js"),
  ])
  const account = savedAccount(env, profile)
  if (!account) {
    throw new CliError(
      "authentication_error",
      `profile ${profile} has no Google account yet; ${OWNER_RUNS}; to fix: ${IDENTITY.command} ${profile} session start`,
      { reason: "session.missing" },
    )
  }
  const key = { provider: PROVIDER.name, account }
  const locked = Boolean(env[`${IDENTITY.envPrefix}_PROFILE_LOCK`])
  // So `events list --source gcal:<profile>` finds this account by its profile, as tg's and max's lists do. A
  // profile signed in but never opened has no store row, and `--source` would leave it out without a word; with
  // one, the answer names it and says it has no synced calendar. A lock keeps the other profiles out of reach.
  const rows: [ProfileRow, ...ProfileRow[]] = [[profile, key]]
  if (command.opts<{ source?: string }>().source !== undefined && !locked)
    for (const [other, address] of signedInAccounts(env, configuredProfiles))
      rows.push([other, { provider: PROVIDER.name, account: address }])
  const { store, accountId } = await storeFor(env, readOnly, profileRows(rows), openGcalStore)
  const { keyring, fetch, signal } = environment
  let api: ReturnType<typeof googleApi> | undefined
  const google = () =>
    (api ??= wordedApi(
      googleApi(apiAccess({ env, profile, signInCommand: signInWords(profile), keyring, fetch, signal })),
      profile,
    ))
  // The run's settings, not resolveSettings: they carry the levels `mcp serve --permission` tightened.
  const settings = () => baseContext(command, configuration.resolveSettings).settings
  let source: ReturnType<typeof googleCalendarSource> | undefined
  let writer: ReturnType<typeof googleCalendarWriter> | undefined
  let feeds: ReturnType<typeof icsFeeds> | undefined
  const googleWriter = () => (writer ??= googleCalendarWriter(google()))
  return {
    profile,
    account: key,
    accountId,
    store: store.calendar,
    messages: store,
    env,
    locked,
    source: () => (source ??= googleCalendarSource(google())),
    writes: () => ({
      writer: googleWriter(),
      app: IDENTITY,
      env,
      // Read on every write, with the command's own --permission and the read-only lock, as the shared check sees them.
      settings: () => ({ ...settings(), permissionDefaults: permissions.defaults }),
      // An api key joins a shared write only when it stops or asks: at `allow` it would add a key to every question.
      extraKeys: (write) => writeKeys(write).filter((one) => levelFor(settings().permissions, one).level !== "allow"),
    }),
    feeds: () =>
      (feeds ??= icsFeeds({
        registry: feedRegistry(env, profile, keyring),
        zone: timezoneOf(),
        ...(fetch ? { fetch } : {}),
        ...(signal ? { signal } : {}),
      })),
    close: () => store.close(),
  }
}

/** cli-core's shared calendar commands over Google. */
export const calendarCommands = (): Command[] => {
  const holder = new Command(IDENTITY.command)
  addCalendarCommands(holder, {
    app: IDENTITY,
    open: openProfile,
    freeBusy: true,
    serverSearch: true,
    feeds: true,
    writes: { quickAdd: true, move: true, importEvent: true, conferences: CONFERENCES },
  })
  for (const group of holder.commands) if (group.commands.length) annotate(group, { effects: NO_EFFECTS })
  holder.commands.find((group) => group.name() === "calendars")?.addCommand(calendarPeopleCommand(openProfile))
  return [...holder.commands]
}
