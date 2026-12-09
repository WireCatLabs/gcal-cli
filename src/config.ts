import {
  CALENDAR_WRITE_DEFAULTS,
  CALENDAR_WRITE_KEYS,
  type CalendarWrite,
  type Configuration,
  commandPathKey,
  commandPermissions,
  type Level,
  type Settings,
  settingsFor,
} from "@wirecat/cli-core"
import * as v from "valibot"
import { describedKeysOf } from "./api-keys.js"
import { operations } from "./generated/manifest.js"
import { IDENTITY } from "./identity.js"

/** Deleting every event of the main calendar stays with the owner at a terminal. */
export const OWNER_ONLY = /^calendar\.calendars\.clear$/

/** Losing a whole calendar is denied until the owner allows it (NEED-2051): `ask` runs without a question over MCP. */
const DENIED = /^calendar\.calendars\.(clear|delete|transferOwnership)$/

export const apiKey = (method: string): string => `api.${method}`

/** The generated method each shared write calls, so denying `api` cannot be bypassed through `events create`. */
const WRITE_METHODS: Record<CalendarWrite, string[]> = {
  create: ["calendar.events.insert"],
  "quick-add": ["calendar.events.quickAdd"],
  import: ["calendar.events.import"],
  // A switch between timed and all-day replaces the event with events.update.
  update: ["calendar.events.patch", "calendar.events.update"],
  delete: ["calendar.events.delete"],
  respond: ["calendar.events.patch"],
  move: ["calendar.events.move"],
}

export const writeKeys = (write: CalendarWrite): string[] => WRITE_METHODS[write].map(apiKey)

/** As the shared writes (WC-PERM-22): an ordinary change is allowed, a delete asks, a lost calendar is denied. */
const apiDefault = ({ id, effect }: (typeof operations)[number]): Level => {
  if (DENIED.test(id)) return "deny"
  return effect === "destructive" ? "ask" : "allow"
}

const keyOf = (path: readonly string[]) => {
  if (path[0] !== "api" || path[1] === undefined) return commandPathKey(path)
  // `list` and `show` never reach Google. `call` names its method only in its arguments, so it checks
  // api.<method> itself once it knows which.
  if (["call", "list", "show"].includes(path[1])) return null
  const operation = operations.find((one) => one.command === path[1])
  return operation ? apiKey(operation.id) : commandPathKey(path)
}

const WRITE_COMMANDS: Record<string, CalendarWrite> = {
  "events create": "create",
  "events import": "import",
  "events update": "update",
  "events delete": "delete",
  "events respond": "respond",
  "events move": "move",
}

export const SHARING_DEFAULTS: Readonly<Record<string, Level>> = {
  "calendars.people.add": "deny",
  "calendars.people.remove": "deny",
}

export const permissions = commandPermissions({
  keyOf,
  // A preview shows the api.* keys the write checks too; `create --text` checks quickAdd's, which a path cannot tell.
  alsoChecks: (path) => {
    const write = WRITE_COMMANDS[path.join(" ")]
    if (write) return writeKeys(write)
    const operation = path[0] === "api" ? operations.find((one) => one.command === path[1]) : undefined
    return operation ? describedKeysOf(operation.id) : []
  },
  extra: [...operations.map((operation) => apiKey(operation.id)), ...CALENDAR_WRITE_KEYS],
  defaults: {
    ...Object.fromEntries(
      operations
        .filter((operation) => operation.effect !== "read" && apiDefault(operation) !== "allow")
        .map((operation) => [apiKey(operation.id), apiDefault(operation)]),
    ),
    ...CALENDAR_WRITE_DEFAULTS,
    // Sharing reaches another person, so it waits for the owner's line, as mailing attendees does (NEED-3028).
    ...SHARING_DEFAULTS,
  },
})

/**
 * The sharing keys of 0.46.0, whose docs told owners to save them. Sharing is now `calendars people add` and
 * `remove`, with keys of their own, and refusing every command over a key our own docs suggested broke those owners,
 * so gcal leaves these out and warns instead of refusing them as unknown (WC-CMD-8 narrowed by the owner,
 * 2026-12-09). `config set` still refuses them.
 */
export const RETIRED_PERMISSION_KEYS: ReadonlySet<string> = new Set([
  "sharing",
  "sharing.notify",
  "api.calendar.acl",
  ...["insert", "patch", "update", "delete", "get", "list"].map((method) => `api.calendar.acl.${method}`),
])

const shared = settingsFor(IDENTITY, {
  permissions,
  // Only the id: the secret comes from WCGCAL_GOOGLE_CLIENT_SECRET, as cli-core's oauthApp reads it.
  profile: { google_client_id: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))) },
})

const current = (keys: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(keys).filter(([key]) => !RETIRED_PERMISSION_KEYS.has(key)))

const withoutRetiredKeys = <S extends Pick<Settings, "permissions" | "permissionSources" | "savedPermissions">>(
  settings: S,
): S => ({
  ...settings,
  permissions: current(settings.permissions),
  permissionSources: current(settings.permissionSources),
  ...(settings.savedPermissions
    ? { savedPermissions: settings.savedPermissions.filter(({ key }) => !RETIRED_PERMISSION_KEYS.has(key)) }
    : {}),
})

/** cli-core's settings as written, retired keys included, for the warning that names them. */
export const savedSettings = shared.resolveSettings

export const configuration: Configuration = {
  ...shared,
  resolveSettings: ((flags, options) =>
    withoutRetiredKeys(shared.resolveSettings(flags, options))) as Configuration["resolveSettings"],
}

/** Settings only the owner changes, at a terminal: which Google app a sign-in trusts. */
export const OWNER_ONLY_SETTINGS = { settings: ["google_client_id"] }
