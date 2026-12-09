import { CliError } from "@wirecat/cli-base"
import {
  type BaseEnvironment,
  baseContext,
  type EventSink,
  environmentOf,
  fromFile,
  type GlobalFlags,
  googleProvider,
  googleTokenCodec,
  itemOf,
  type OAuthClient,
  oauthSessionCommand,
  outputFor,
  profilesHere,
  refuseOffline,
  rememberAccount,
  renderAnswer,
  writesState,
} from "@wirecat/cli-core"
import { type Command, Option } from "commander"
import { configuration } from "../config.js"
import {
  accountEmail,
  CALENDAR_READ_SCOPE,
  googleClient,
  googleFetch,
  SIGN_IN_SCOPES,
  sessionKeeper,
  sessionStorage,
} from "../google.js"
import {
  ACCESS_LEVELS,
  type Access,
  askingWords,
  GRANT_SCOPES,
  GRANTS,
  type Grant,
  grantMissing,
  grantsOf,
  grantsToAsk,
  grantsToRequire,
  MEET_WRITE_SCOPE,
  providerAccess,
  REMOVED_GRANTS,
  scopesFor,
  WRITE_GRANTS,
} from "../grants.js"
import { IDENTITY } from "../identity.js"
import { savedAccount } from "../session.js"
import { openGcalStore, PROVIDER } from "../store.js"
import { inWords, OWNER_RUNS, signInWords, worded } from "./words.js"

/** What a test hands `run()` in place of Google and the system browser. */
export interface GcalEnvironment extends BaseEnvironment {
  fetch?: typeof fetch
  /** Gets the command, so the entry opens nothing under `--json`, `--no-input`, CI or without a terminal (WC-CMD-15). */
  openBrowser?: (url: string, command?: Command) => Promise<void>
}

export const contextOf = (command: Command) => {
  const environment = environmentOf<GcalEnvironment>(command)
  const env = environment.env ?? process.env
  const flags = command.optsWithGlobals<GlobalFlags>()
  const settings = configuration.resolveSettings(flags, { env })
  const { profile } = settings
  return {
    environment,
    flags,
    settings,
    common: {
      env,
      profile,
      signInCommand: signInWords(profile),
      keyring: environment.keyring,
      fetch: environment.fetch,
      signal: environment.signal,
      trackCloseable: environment.trackCloseable,
    },
  }
}

const isGrant = (value: string): value is Grant => GRANTS.some((grant) => grant === value)

const grantList = (raw: string): Grant[] => {
  const values = raw.split(",").map((value) => value.trim())
  const unknown = values.filter((value) => !isGrant(value))
  const removed = REMOVED_GRANTS.filter((grant) => unknown.includes(grant))
  if (removed.length)
    throw new CliError(
      "validation_error",
      `--grant ${removed.join(", ")} was removed: gcal no longer asks for or changes who can see a calendar, so ` +
        `private events cannot leak; --grant takes ${GRANTS.join(", ")}`,
    )
  if (unknown.length)
    throw new CliError("validation_error", `--grant takes ${GRANTS.join(", ")}; got ${unknown.join(", ")}`)
  return [...new Set(values.filter(isGrant))]
}

interface StartOptions {
  clientFile?: string
  clientId?: string
  access?: Access
  grant?: Grant[]
}

const START_OPTIONS = [
  new Option("--client-file <file>", "your own Desktop app OAuth client JSON; without it, WireCat's app"),
  new Option(
    "--client-id <id>",
    "your own Desktop app OAuth client ID, used instead of WireCat's; its secret comes from WCGCAL_GOOGLE_CLIENT_SECRET",
  ),
  new Option(
    "--access <level>",
    "write (the default): read calendars, create, change and delete events and answer invitations, read Google " +
      "Meet calls and make Google Meet spaces; read: read calendars only",
  )
    .choices(ACCESS_LEVELS)
    .default("write"),
  new Option(
    "--grant <scopes>",
    "fail the sign-in unless Google grants these, comma-separated: write, meetings. Write access asks for " +
      "both; with --access read, meetings adds read access to Google Meet calls, who joined, their transcripts " +
      "and Drive files. Grants the profile holds are kept",
  ).argParser(grantList),
]

const startOptions = (command: Command) => {
  const { access = "write", grant = [] } = command.opts<StartOptions>()
  return { access, named: grant }
}

/** Everything unless `--access read`, which leaves write out; meetings when named or held. */
const grantsAsked = (command: Command): Grant[] => {
  const { access, named } = startOptions(command)
  const writes = named.filter((one) => WRITE_GRANTS.includes(one))
  if (access === "read" && writes.length)
    throw new CliError(
      "validation_error",
      `--access read and --grant ${writes.join(",")} ask for opposite things; choose one`,
    )
  return grantsToAsk(access, named, grantsOf(heldScopes(command)))
}

/** The scopes of the sign-in a new one replaces; where no keyring answers, only the file can hold one. */
const heldScopes = (command: Command): readonly string[] => {
  const { common } = contextOf(command)
  try {
    return sessionStorage(common.env, common.profile, common.keyring).read()?.tokens.scopes ?? []
  } catch {
    return sessionStorage(common.env, common.profile, common.keyring, "file").read()?.tokens.scopes ?? []
  }
}

const scopeMissing = (grants: readonly Grant[]) =>
  new CliError("permission_error", "Google did not grant read access to Calendar", {
    reason: "oauth.scope-missing",
    grant: "read",
    grants: grants.join(","),
  })

/** Google lets the account untick a scope it was asked for, and still signs in. */
const refuseMissingScopes = (granted: readonly string[], grants: readonly Grant[], required: readonly Grant[]) => {
  if (!granted.includes(CALENDAR_READ_SCOPE)) throw scopeMissing(grants)
  const missing = required.find((grant) => !granted.includes(GRANT_SCOPES[grant]))
  if (missing) throw grantMissing(missing, `Google did not grant the ${missing} permission`, grants)
  if (scopesFor(required).includes(MEET_WRITE_SCOPE) && !granted.includes(MEET_WRITE_SCOPE))
    throw grantMissing(["write", "meetings"], "Google did not grant the permission to make Google Meet spaces", grants)
}

const refuseUnticked = (command: Command, granted: readonly string[]) => {
  if (!signingIn(command)) return refuseMissingScopes(granted, [], [])
  const asked = grantsAsked(command)
  refuseMissingScopes(granted, asked, grantsToRequire(asked, startOptions(command).named))
}

const signingIn = (command: Command) => command.name() === "start"

/** cli-core's status lists the scopes; a read-only sign-in also gets the line that makes it read-write. */
const sayIfReadOnly = (command: Command) => {
  if (providerAccess(heldScopes(command)) === "read")
    outputFor(command).streams.diagnostic(
      `sign-in is read-only; ${OWNER_RUNS}; for write: ${signInWords(contextOf(command).common.profile)}\n`,
    )
}

/** A refresh or a revoke needs the client the profile signed in with, and its secret. */
const clientOf = (command: Command, saved?: { client?: OAuthClient | undefined }): OAuthClient => {
  if (saved?.client) return saved.client
  const { settings, common } = contextOf(command)
  const { clientFile, clientId } = command.opts<StartOptions>()
  const configClientId = fromFile<string | undefined>(settings, "google_client_id", undefined).value
  try {
    return googleClient(common.env, { file: clientFile, clientId, configClientId })
  } catch (error) {
    throw inWords(error, common.profile)
  }
}

const accessOf = (scopes: readonly string[], env: NodeJS.ProcessEnv) => ({
  provider: providerAccess(scopes),
  wirecat: writesState(IDENTITY, env).on ? "on" : "off",
})

const verifyAccount = (command: Command, accessToken: string, events: EventSink, scopes: readonly string[]) => {
  const { common } = contextOf(command)
  return worded(common.profile, async () => {
    refuseUnticked(command, scopes)
    const account = await accountEmail(accessToken, common.fetch ?? googleFetch, common.signal, events)
    const saved = savedAccount(common.env, common.profile)
    if (!signingIn(command) && saved && saved !== account)
      throw new CliError("authentication_error", "the saved sign-in belongs to another account", {
        reason: "profile.wrong-account",
        next: "sign-in",
      })
    return {
      id: account,
      account: { account, grants: grantsOf(scopes), access: accessOf(scopes, common.env) },
    }
  })
}

/** cli-core's status has no place for what the scopes allow; this is its action with `access` added, as drive's. */
async function statusWithAccess(this: Command, args: { check?: boolean }) {
  const { common } = contextOf(this)
  const { profile } = common
  const answer = (item: Record<string, unknown>) => renderAnswer(this, outputFor(this), itemOf(item))
  const saved = sessionStorage(common.env, profile, common.keyring).read()
  if (!saved) return answer({ profile, state: "missing", verified: false })
  const { scopes, expiresAt, refreshExpiresAt } = saved.tokens
  const state = {
    profile,
    state: "saved",
    scopes,
    access: accessOf(scopes, common.env),
    expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
    ...(refreshExpiresAt ? { refresh_expires_at: new Date(refreshExpiresAt).toISOString() } : {}),
  }
  if (!args.check) return answer({ ...state, verified: false })
  refuseOffline(this, "Google")
  const keeper = sessionKeeper({ ...common, client: clientOf(this, saved) })
  const { account } = await baseContext(this, configuration.resolveSettings).run(async (events) => {
    const tokens = await keeper.tokens()
    if (!tokens.accessToken) throw new CliError("authentication_error", "Google returned no access token")
    return verifyAccount(this, tokens.accessToken, events, tokens.scopes)
  })
  answer({ ...account, ...state, verified: true })
}

export const sessionCommand = (): Command => {
  const session = gcalSession()
  session.commands
    .find((command) => command.name() === "status")
    ?.action(statusWithAccess)
    .hook("postAction", sayIfReadOnly)
  return session
}

const gcalSession = (): Command =>
  oauthSessionCommand({
    app: IDENTITY,
    resolveSettings: configuration.resolveSettings,
    providerId: "google",
    service: "Google",
    codec: googleTokenCodec,
    startOptions: START_OPTIONS,
    preset: (command, steps) => {
      const { common } = contextOf(command)
      const saved = signingIn(command) ? undefined : sessionStorage(common.env, common.profile, common.keyring).read()
      const client = clientOf(command, saved)
      if (steps && !client.clientSecret)
        outputFor(command).streams.diagnostic(
          "your Google app has no secret here, and Google refuses a Desktop app without one: set WCGCAL_GOOGLE_CLIENT_SECRET\n",
        )
      const grants = signingIn(command) ? grantsAsked(command) : []
      // Only `session start` passes the steps; a refresh or a revoke asks the owner nothing.
      if (steps)
        outputFor(command).streams.diagnostic(
          `${askingWords(grants, grantsToRequire(grants, startOptions(command).named))}\n`,
        )
      return { provider: googleProvider(client), scopes: [...SIGN_IN_SCOPES, ...scopesFor(grants)], rotating: false }
    },
    verify: verifyAccount,
    claim: (env, profile, account) => {
      const previous = savedAccount(env, profile)
      if (previous && previous !== account)
        throw new CliError("authentication_error", "this profile belongs to another account; use a new profile", {
          reason: "profile.wrong-account",
        })
      const other = profilesHere(IDENTITY, [], env).find(
        (name) => name !== profile && savedAccount(env, name) === account,
      )
      if (other)
        throw new CliError("validation_error", `this Google account is already signed in as profile ${other}`, {
          reason: "profile.same-account",
        })
    },
    afterSignIn: async (command, { env, profile, id }) => {
      rememberAccount(IDENTITY, profile, id, env)
      const store = await openGcalStore(env)
      let closed: Promise<void> | undefined
      const close = () => (closed ??= store.close())
      environmentOf<GcalEnvironment>(command).trackCloseable?.({ close })
      try {
        await store.accounts.saveProfile(IDENTITY.command, profile, { provider: PROVIDER.name, account: id })
      } finally {
        await close()
      }
    },
  })
