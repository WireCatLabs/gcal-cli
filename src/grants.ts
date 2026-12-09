import { CliError } from "@wirecat/cli-base"

// Kept here, not imported from google.ts, which imports identity and the fetch layer.
const READ_SCOPE = "https://www.googleapis.com/auth/calendar.readonly"
/** What a sign-in adds for writing, unless `--access read`: events, never whole calendars. */
export const EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events"
/** The Google Meet calls, their people, transcripts and Drive files. */
export const MEET_READ_SCOPE = "https://www.googleapis.com/auth/meetings.space.readonly"
/**
 * Write with meetings: make meeting spaces and change the ones gcal made. Not `meetings.space.settings`, which
 * changes the settings of every call of the account.
 */
export const MEET_WRITE_SCOPE = "https://www.googleapis.com/auth/meetings.space.created"

/**
 * Who can see a calendar. Google offers no narrower scope: this one may grant any role, so gcal's own commands grant
 * free/busy alone (`src/sharing.ts`). Not `calendar.calendars`, which also empties and deletes them.
 */
export const ACLS_SCOPE = "https://www.googleapis.com/auth/calendar.acls"

export const GRANTS = ["write", "sharing", "meetings"] as const
export type Grant = (typeof GRANTS)[number]
/** The read scope stays beside it: listing calendars needs it, and `calendar.events` does not cover that. */
export const GRANT_SCOPES: Record<Grant, string> = {
  write: EVENTS_SCOPE,
  sharing: ACLS_SCOPE,
  meetings: MEET_READ_SCOPE,
}

/** Meet writes need both words: `write` alone must not reach a second Google service, and `meetings` stays read-only. */
export const scopesFor = (grants: readonly Grant[]): string[] => [
  ...grants.map((grant) => GRANT_SCOPES[grant]),
  ...(grants.includes("write") && grants.includes("meetings") ? [MEET_WRITE_SCOPE] : []),
]

/** What saved scopes allow, in `--grant`'s words. */
export const grantsOf = (scopes: readonly string[]): Grant[] =>
  GRANTS.filter((grant) => scopes.includes(GRANT_SCOPES[grant]))

export const ACCESS_LEVELS = ["read", "write"] as const
export type Access = (typeof ACCESS_LEVELS)[number]

/** The grants that change something at Google; `--access read` asks for none of them. */
export const WRITE_GRANTS: readonly Grant[] = ["write", "sharing"]

/**
 * What a sign-in asks for: every grant unless `--access read`, which asks only for meetings, when named or held. A new
 * sign-in replaces every scope, so leaving a held one out would take it away.
 */
export const grantsToAsk = (access: Access, named: readonly Grant[], held: readonly Grant[]): Grant[] =>
  GRANTS.filter(
    (grant) => access === "write" || (!WRITE_GRANTS.includes(grant) && (named.includes(grant) || held.includes(grant))),
  )

/**
 * The grants a sign-in fails without. Sharing and meetings come with write unasked, and the owner may untick them on
 * Google's page, a held one too; a command that needs one later names the sign-in that adds it.
 */
export const grantsToRequire = (asked: readonly Grant[], named: readonly Grant[]): Grant[] =>
  asked.filter((grant) => grant === "write" || named.includes(grant))

/** What `session status` and the sign-in answer show of the provider's side. */
export const providerAccess = (scopes: readonly string[] | undefined): "read" | "read-write" | "unknown" =>
  !scopes ? "unknown" : scopes.includes(EVENTS_SCOPE) ? "read-write" : scopes.includes(READ_SCOPE) ? "read" : "unknown"

const WHAT: Record<Grant, string> = {
  write: "create, change and delete events (calendar.events)",
  sharing: "share a calendar's free/busy times with people you name (calendar.acls)",
  meetings: "read Google Meet calls, who joined, their transcripts and Drive files (meetings.space.readonly)",
}

const UNTICKED: Record<Grant, string> = { write: "events", sharing: "sharing", meetings: "Google Meet" }

/** The line `session start` prints before the browser opens, so the owner knows what the consent screen will ask. */
export const askingWords = (grants: readonly Grant[], required: readonly Grant[] = grants): string => {
  const parts = [
    "read your calendars",
    ...grants.map((grant) => WHAT[grant]),
    ...(scopesFor(grants).includes(MEET_WRITE_SCOPE)
      ? ["make Google Meet spaces and change the ones gcal made (meetings.space.created)"]
      : []),
  ]
  const optional = grants.filter((grant) => !required.includes(grant)).map((grant) => UNTICKED[grant])
  const choice = grants.includes("write")
    ? "read only: add --access read"
    : "to change events too: leave out --access read"
  const untick = optional.length ? [`${optional.join(" and ")} may be unticked on Google's page`] : []
  return `Asking Google for: ${parts.join(", and ")}; ${[...untick, choice].join("; ")}`
}

/**
 * A grant the sign-in lacks. A new sign-in replaces every scope the profile held, so `grants` names those too: signing
 * in with the missing one alone would take the others away.
 */
export const grantMissing = (grant: Grant | readonly Grant[], message: string, held: readonly Grant[] = []) => {
  const needed: readonly Grant[] = typeof grant === "string" ? [grant] : grant
  return new CliError("permission_error", message, {
    reason: "oauth.scope-missing",
    grant: needed.join(","),
    grants: GRANTS.filter((one) => needed.includes(one) || held.includes(one)).join(","),
    sent: false,
  })
}
