import { CliError, isCliError } from "@wirecat/cli-base"
import type { GoogleApi } from "../google-api.js"
import { IDENTITY } from "../identity.js"

const LIST_METHODS = `run ${IDENTITY.command} api list`
// A sign-in opens the owner's browser and a consent screen, so an agent that runs it only stalls.
export const OWNER_RUNS =
  "the owner runs the fix (a terminal, or WireCat Desktop); an agent shows this line and does not run it"

const fixFor = (error: CliError, start: string): string | undefined => {
  const { reason, grant, grants, next } = error.details
  switch (reason) {
    case "oauth.expired":
    case "session.missing":
      return `${OWNER_RUNS}; to fix: ${start}`
    // At sign-in the same reason means "use a new profile": signing in again there is what was just refused.
    case "profile.wrong-account":
      return next === "sign-in" ? `${OWNER_RUNS}; to fix: ${start}` : undefined
    case "oauth.scope-missing": {
      if (typeof grant !== "string") return undefined
      const asked = (typeof grants === "string" ? grants : grant).split(",").filter(Boolean)
      const extras = asked.filter((one) => one !== "write" && one !== "read")
      // A profile that holds no write keeps it that way: the line adds what is missing, it does not widen the rest.
      // Sharing is a write grant, which `--access read` refuses, so needing it means a read-write sign-in.
      const line = [
        start,
        ...(asked.includes("write") || asked.includes("sharing") ? [] : ["--access read"]),
        ...(extras.length ? [`--grant ${extras.join(",")}`] : []),
      ].join(" ")
      // The line goes last so a reader can take everything after "to fix: " as the command.
      return `leave every box ticked on Google's page; ${OWNER_RUNS}; to fix: ${line}`
    }
    case "api.unknown-method":
      return LIST_METHODS
    default:
      return undefined
  }
}

/** The command that signs a profile in; the layers below take these words from here and never write them. */
export const signInWords = (profile: string): string => `${IDENTITY.command} ${profile} session start`

/** The sign-in layers name a reason; the command to type is written here, where the commands are known. */
export const inWords = (error: unknown, profile: string): unknown => {
  if (!isCliError(error)) return error
  const fix = fixFor(error, signInWords(profile))
  return fix ? new CliError(error.code, `${error.message}; ${fix}`, error.details) : error
}

/** A method name the api layers do not know, with the command that lists the ones they do; needs no profile. */
export const methodInWords = (error: unknown): unknown =>
  isCliError(error) && error.details.reason === "api.unknown-method"
    ? new CliError(error.code, `${error.message}; ${LIST_METHODS}`, error.details)
    : error

export const worded = async <T>(profile: string, act: () => Promise<T>): Promise<T> => {
  try {
    return await act()
  } catch (error) {
    throw inWords(error, profile)
  }
}

export const wordedApi = (api: GoogleApi, profile: string): GoogleApi => ({
  call: (...args) => worded(profile, () => api.call(...args)),
})
