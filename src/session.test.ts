import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { brokenKeyring, type KeyringStore, memoryKeyring, systemKeyring } from "@wirecat/cli-base"
import { openStore, storePath } from "@wirecat/cli-core"
import type { Command } from "commander"
import { describe, expect, it, vi } from "vitest"
import { CALENDAR_READ_SCOPE, googleClient, moveOldSignInFile, sessionStorage, storageOf } from "./google.js"
import { EVENTS_SCOPE, MEET_READ_SCOPE, MEET_WRITE_SCOPE } from "./grants.js"
import { run } from "./program.js"
import { savedAccount } from "./session.js"

const ACCESS = "fixture-access-token-7Qm2"
const REFRESHED = "fixture-refreshed-token-9Kd4"
const REFRESH = "fixture-refresh-token-3Xv8"
const SECRET = "fixture-client-secret-5Lp1"
const MARKERS = [ACCESS, REFRESHED, REFRESH, SECRET, "fixture-code"]
const READ_ONLY = `openid https://www.googleapis.com/auth/userinfo.email ${CALENDAR_READ_SCOPE}`
const GRANTED = `${READ_ONLY} ${EVENTS_SCOPE}`
// Held by sign-ins of the unreleased build that asked for sharing.
const ACLS = "https://www.googleapis.com/auth/calendar.acls"
const EVERY = `${GRANTED} ${MEET_READ_SCOPE} ${MEET_WRITE_SCOPE}`
const ASKED = `openid email ${CALENDAR_READ_SCOPE} ${EVENTS_SCOPE} ${MEET_READ_SCOPE} ${MEET_WRITE_SCOPE}`

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const google = (
  options: { email?: string; scope?: string; expiresIn?: number; userinfo?: () => Promise<Response> } = {},
) => {
  const requests: { url: string; body: string; authorization: string | null }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    requests.push({ url, body: String(init?.body ?? ""), authorization: headers.get("authorization") })
    if (url === "https://oauth2.googleapis.com/token") {
      const grant = new URLSearchParams(String(init?.body)).get("grant_type")
      return json({
        access_token: grant === "refresh_token" ? REFRESHED : ACCESS,
        ...(grant === "authorization_code" ? { refresh_token: REFRESH } : {}),
        expires_in: options.expiresIn ?? 3600,
        scope: options.scope ?? GRANTED,
        token_type: "Bearer",
      })
    }
    if (url === "https://openidconnect.googleapis.com/v1/userinfo")
      return (
        options.userinfo?.() ?? json({ sub: "1", email: options.email ?? "owner@example.com", email_verified: true })
      )
    return json({ error: "not_found" }, 404)
  })
  return { fetch, requests }
}

// Answers Google's loopback redirect as the browser would after consent.
const consent = async (url: string) => {
  const authorize = new URL(url)
  const back = new URL(authorize.searchParams.get("redirect_uri") ?? "")
  back.searchParams.set("state", authorize.searchParams.get("state") ?? "")
  back.searchParams.set("code", "fixture-code")
  await globalThis.fetch(back)
}

const clientFile = (mode = 0o600) => {
  const file = join(mkdtempSync(join(tmpdir(), "client-")), "client.json")
  writeFileSync(file, JSON.stringify({ installed: { client_id: "fixture-client.apps", client_secret: SECRET } }))
  chmodSync(file, mode)
  return file
}

const homeOnly = () => {
  const home = mkdtempSync(join(tmpdir(), "home-"))
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("WCGCAL_")))
  const xdg = {
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(home, ".cache"),
  }
  return { ...env, HOME: home, ...xdg }
}

// `paths: "default"` is the owner's layout: no WCGCAL_*_DIR, so the keyring service is plain `gcal-cli`.
const harness = (keyring: KeyringStore = memoryKeyring(), paths: "overridden" | "default" = "overridden") => {
  const env: NodeJS.ProcessEnv =
    paths === "default"
      ? homeOnly()
      : {
          ...process.env,
          WCGCAL_CONFIG_DIR: mkdtempSync(join(tmpdir(), "config-")),
          WCGCAL_STATE_DIR: mkdtempSync(join(tmpdir(), "state-")),
        }
  const opened: string[] = []
  const commands: Command[] = []
  const gcal = async (argv: string[], fake = google()) => {
    const out: string[] = []
    const err: string[] = []
    const code = await run(argv, {
      streams: {
        data: (text) => out.push(text),
        diagnostic: (text) => {
          err.push(text)
          // With --no-browser the owner opens the printed address by hand.
          const printed = /^Open Google sign-in: (\S+)/.exec(text)?.[1]
          if (printed && argv.includes("--no-browser")) void consent(printed)
        },
      },
      tty: false,
      env,
      keyring,
      fetch: fake.fetch,
      openBrowser: async (url: string, command?: Command) => {
        opened.push(url)
        if (command) commands.push(command)
        await consent(url)
      },
    })
    return { code, out: out.join("\n"), err: err.join("\n") }
  }
  return { gcal, env, keyring, opened, commands }
}

const item = (text: string) => JSON.parse(text).item
const failure = (err: string) => JSON.parse(err.trim().split("\n").at(-1) ?? "").error
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })

describe("session start", () => {
  it("signs in with either write switch off, and says WireCat writes are off", async () => {
    for (const setup of [{ writes_off: ["gcal"] }, { permissions: "readonly" }]) {
      const { gcal, env } = harness()
      const shared = mkdtempSync(join(tmpdir(), "gcal-shared-"))
      writeFileSync(join(shared, "config.json"), JSON.stringify({ setup }))
      env.WIRECAT_CONFIG_DIR = shared
      const started = await gcal(["personal", "session", "start", "--client-file", clientFile(), "--json"])
      expect(started.code, started.err).toBe(0)
      expect(item(started.out)).toMatchObject({ access: { provider: "read-write", wirecat: "off" } })
    }
  })

  it("signs in to read calendars, change events and use Meet, and registers the provider", async () => {
    const { gcal, env, opened, commands } = harness()
    const fake = google({ scope: EVERY })
    const file = clientFile()
    const started = await gcal(["personal", "session", "start", "--client-file", file, "--json"], fake)
    expect(started.code).toBe(0)
    expect(item(started.out)).toEqual({
      profile: "personal",
      signed_in: true,
      account: "owner@example.com",
      scopes: EVERY.split(" "),
      grants: ["write", "meetings"],
      access: { provider: "read-write", wirecat: "on" },
    })
    expect(started.out.trim().split("\n")).toHaveLength(1)
    expect(started.err).toContain(
      "Asking Google for: read your calendars, and create, change and delete events (calendar.events), and read " +
        "Google Meet calls, who joined, their transcripts and Drive files (meetings.space.readonly), and make Google " +
        "Meet spaces and change the ones gcal made (meetings.space.created); Google Meet may be unticked on Google's " +
        "page; read only: add --access read",
    )
    expect(started.err).not.toContain("calendar.acls")
    const named = await gcal(
      ["other", "session", "start", "--client-file", file, "--grant", "meetings", "--json"],
      google({ email: "other@example.com", scope: EVERY }),
    )
    expect(named.err).toContain("(meetings.space.created); read only")

    // The entry reads the command's --json and opens no browser for it (WC-CMD-15).
    expect(commands[0]?.optsWithGlobals()).toMatchObject({ json: true })
    const authorize = new URL(opened[0] ?? "")
    expect(authorize.origin + authorize.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
    expect(authorize.searchParams.get("scope")).toBe(ASKED)
    expect(authorize.searchParams.get("scope")).not.toContain("auth/calendar ")
    expect(authorize.searchParams.get("access_type")).toBe("offline")
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256")
    expect(started.err).toContain('"open_url"')

    const [exchange, lookup] = fake.requests
    const exchanged = new URLSearchParams(exchange?.body)
    expect([exchanged.get("grant_type"), exchanged.get("client_secret")]).toEqual(["authorization_code", SECRET])
    expect(lookup).toEqual({
      url: "https://openidconnect.googleapis.com/v1/userinfo",
      body: "",
      authorization: `Bearer ${ACCESS}`,
    })

    const store = await openStore({ path: storePath(env), env, command: "gcal" })
    try {
      expect(await store.accounts.profiles()).toMatchObject({
        gcal: { personal: { provider: "google-calendar", account: "owner@example.com" } },
      })
    } finally {
      await store.close()
    }
  })

  it("keeps the client secret so a later refresh works without the client file", async () => {
    const { gcal } = harness()
    expect(
      (await gcal(["work", "session", "start", "--client-file", clientFile()], google({ expiresIn: 1 }))).code,
    ).toBe(0)
    const fake = google({ email: "owner@example.com" })
    const status = await gcal(["work", "session", "status", "--check", "--json"], fake)
    expect(status.code).toBe(0)
    expect(item(status.out)).toMatchObject({ state: "saved", verified: true, account: "owner@example.com" })
    const refresh = new URLSearchParams(fake.requests[0]?.body)
    expect(refresh.get("grant_type")).toBe("refresh_token")
    expect(refresh.get("refresh_token")).toBe(REFRESH)
    expect(refresh.get("client_secret")).toBe(SECRET)
    expect(fake.requests[1]?.authorization).toBe(`Bearer ${REFRESHED}`)
  })

  it("refuses a sign-in that left Calendar unticked, and saves nothing", async () => {
    const { gcal } = harness()
    const refused = await gcal(
      ["personal", "session", "start", "--client-file", clientFile(), "--json"],
      google({ scope: "openid https://www.googleapis.com/auth/userinfo.email" }),
    )
    expect(refused.code).not.toBe(0)
    expect(failure(refused.err)).toMatchObject({ code: "permission_error", reason: "oauth.scope-missing" })
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "missing" })
  })

  it("--access read asks for the read-only set, as WireCat Desktop asks with Allow changes off", async () => {
    const { gcal, opened } = harness()
    const fake = google({ scope: READ_ONLY })
    // Desktop's words for the sign-in, with --access read after them.
    const started = await gcal(
      ["personal", "session", "start", "--json", "--client-file", clientFile(), "--access", "read"],
      fake,
    )
    expect(started.code).toBe(0)
    expect(item(started.out)).toMatchObject({ grants: [], access: { provider: "read" } })
    expect(new URL(opened[0] ?? "").searchParams.get("scope")).toBe(`openid email ${CALENDAR_READ_SCOPE}`)
    expect(started.err).toContain(
      "Asking Google for: read your calendars; to change events too: leave out --access read",
    )
    expect(item((await gcal(["personal", "session", "status", "--check", "--json"], fake)).out)).toMatchObject({
      access: { provider: "read" },
      verified: true,
    })
    const offline = google()
    expect(item((await gcal(["personal", "session", "status", "--json"], offline)).out)).toMatchObject({
      access: { provider: "read", wirecat: "on" },
      verified: false,
    })
    expect(offline.fetch).not.toHaveBeenCalled()
    const shown = await gcal(["personal", "session", "status"])
    expect(shown.err).toContain("does not run it; for write: gcal personal session start")
    expect(shown.err.match(/sign-in is read-only/g)).toHaveLength(1)
  })

  it("--grant write stays accepted as the default, and status shows the write scope", async () => {
    const { gcal, opened } = harness()
    const fake = google()
    const started = await gcal(
      ["personal", "session", "start", "--client-file", clientFile(), "--grant", "write", "--json"],
      fake,
    )
    expect(item(started.out)).toMatchObject({ grants: ["write"] })
    expect(new URL(opened[0] ?? "").searchParams.get("scope")).toBe(ASKED)
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({
      scopes: expect.arrayContaining([EVENTS_SCOPE]),
      access: { provider: "read-write" },
    })
    expect(item((await gcal(["personal", "session", "status", "--check", "--json"], fake)).out)).toMatchObject({
      grants: ["write"],
      access: { provider: "read-write" },
      verified: true,
    })
    expect((await gcal(["personal", "session", "status"])).err).not.toContain("read-only")
    const both = await gcal([
      "personal",
      "session",
      "start",
      "--client-file",
      clientFile(),
      "--access",
      "read",
      "--grant",
      "write",
      "--json",
    ])
    expect(failure(both.err)).toMatchObject({ code: "validation_error" })
  })

  it("signs in when the account unticked Meet, which a later command names the sign-in for", async () => {
    const { gcal } = harness()
    const started = await gcal(["personal", "session", "start", "--client-file", clientFile(), "--json"], google())
    expect(started.code, started.err).toBe(0)
    expect(item(started.out)).toMatchObject({ grants: ["write"], access: { provider: "read-write" } })
  })

  it("refuses --grant sharing before the browser opens, saying sharing was removed", async () => {
    const { gcal, opened } = harness()
    for (const grant of ["sharing", "write,sharing"]) {
      const refused = await gcal(
        ["personal", "session", "start", "--client-file", clientFile(), "--grant", grant, "--json"],
        google({ scope: EVERY }),
      )
      expect(failure(refused.err)).toMatchObject({ code: "validation_error" })
      expect(failure(refused.err).message).toContain("--grant sharing was removed")
      expect(failure(refused.err).message).toContain("--grant takes write, meetings")
    }
    expect(opened).toEqual([])
  })

  it("keeps a sign-in that holds calendar.acls, and never asks for it or the scope that empties calendars", async () => {
    const { gcal, opened } = harness()
    const file = clientFile()
    const older = google({ scope: `${EVERY} ${ACLS}` })
    const started = await gcal(["personal", "session", "start", "--client-file", file, "--json"], older)
    expect(item(started.out)).toMatchObject({ grants: ["write", "meetings"], access: { provider: "read-write" } })
    expect((await gcal(["personal", "session", "status", "--json"])).code).toBe(0)
    expect((await gcal(["personal", "session", "start", "--client-file", file], older)).code).toBe(0)
    for (const url of opened) {
      expect(new URL(url).searchParams.get("scope")).toBe(ASKED)
      expect(new URL(url).searchParams.get("scope")).not.toContain("calendar.calendars")
    }
  })

  it("a sign-in again keeps the grants held; only --access read drops write", async () => {
    const { gcal, opened } = harness()
    const file = clientFile()
    const shared = google({ scope: EVERY })
    expect(
      (await gcal(["personal", "session", "start", "--client-file", file, "--grant", "meetings"], shared)).code,
    ).toBe(0)
    expect((await gcal(["personal", "session", "start", "--client-file", file], shared)).code).toBe(0)
    expect(new URL(opened[1] ?? "").searchParams.get("scope")).toBe(ASKED)
    const read = await gcal(
      ["personal", "session", "start", "--client-file", file, "--access", "read", "--json"],
      google({ scope: `${READ_ONLY} ${MEET_READ_SCOPE}` }),
    )
    expect(item(read.out)).toMatchObject({ grants: ["meetings"], access: { provider: "read" } })
    expect(new URL(opened[2] ?? "").searchParams.get("scope")).toBe(
      `openid email ${CALENDAR_READ_SCOPE} ${MEET_READ_SCOPE}`,
    )
    const write = await gcal(
      ["personal", "session", "start", "--client-file", file, "--access", "read", "--grant", "write", "--json"],
      shared,
    )
    expect(failure(write.err)).toMatchObject({ code: "validation_error" })
    expect(failure(write.err).message).toContain("--access read and --grant write")
  })

  it("status of a read-only sign-in names the profile's own session start line", async () => {
    const { gcal } = harness()
    const started = await gcal(
      ["work", "session", "start", "--client-file", clientFile(), "--access", "read"],
      google({ scope: READ_ONLY }),
    )
    expect(started.code).toBe(0)
    const shown = await gcal(["work", "session", "status"])
    expect(shown.err).toContain("sign-in is read-only; the owner runs the fix")
    expect(shown.err).toContain("for write: gcal work session start\n")
    expect(shown.err).not.toContain("<profile>")
  })

  it("--grant meetings asks for Meet, and an unticked grant names every grant to ask again", async () => {
    const { gcal, opened } = harness()
    const read = await gcal(
      [
        "personal",
        "session",
        "start",
        "--client-file",
        clientFile(),
        "--grant",
        "meetings",
        "--access",
        "read",
        "--json",
      ],
      google({ scope: `${READ_ONLY} ${MEET_READ_SCOPE}` }),
    )
    expect(item(read.out)).toMatchObject({ grants: ["meetings"] })
    expect(new URL(opened[0] ?? "").searchParams.get("scope")).toBe(
      `openid email ${CALENDAR_READ_SCOPE} ${MEET_READ_SCOPE}`,
    )
    const both = await gcal(
      ["other", "session", "start", "--client-file", clientFile(), "--grant", "meetings", "--json"],
      google({ email: "other@example.com", scope: `${GRANTED} ${MEET_READ_SCOPE} ${MEET_WRITE_SCOPE}` }),
    )
    expect(item(both.out)).toMatchObject({ grants: ["write", "meetings"] })
    expect(new URL(opened[1] ?? "").searchParams.get("scope")).toBe(ASKED)
    const noSpaces = await gcal(
      ["third", "session", "start", "--client-file", clientFile(), "--grant", "meetings", "--json"],
      google({ email: "third@example.com", scope: `${GRANTED} ${MEET_READ_SCOPE}` }),
    )
    expect(failure(noSpaces.err)).toMatchObject({ code: "permission_error", reason: "oauth.scope-missing" })
    expect(failure(noSpaces.err).message).toContain(
      "leave every box ticked on Google's page; the owner runs the fix (a terminal, or WireCat Desktop); an agent " +
        "shows this line and does not run it; to fix: gcal third session start",
    )
    const unticked = await gcal(
      ["third", "session", "start", "--client-file", clientFile(), "--grant", "meetings", "--json"],
      google({ email: "third@example.com" }),
    )
    expect(failure(unticked.err)).toMatchObject({ code: "permission_error", reason: "oauth.scope-missing" })
    expect(failure(unticked.err).message).toMatch(/to fix: gcal third session start$/)
  })

  it("refuses a sign-in where the account unticked write, and an unknown grant", async () => {
    const { gcal } = harness()
    const unticked = await gcal(
      ["personal", "session", "start", "--client-file", clientFile(), "--json"],
      google({ scope: READ_ONLY }),
    )
    expect(failure(unticked.err)).toMatchObject({ code: "permission_error", reason: "oauth.scope-missing" })
    expect(failure(unticked.err).message).toMatch(/to fix: gcal personal session start$/)
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "missing" })
    const unknown = await gcal([
      "personal",
      "session",
      "start",
      "--client-file",
      clientFile(),
      "--grant",
      "admin",
      "--json",
    ])
    expect(failure(unknown.err)).toMatchObject({ code: "validation_error" })
  })

  it("refuses another account on the same profile, and the same account on a second profile", async () => {
    const { gcal } = harness()
    const file = clientFile()
    expect((await gcal(["home", "session", "start", "--client-file", file])).code).toBe(0)
    const other = await gcal(
      ["home", "session", "start", "--client-file", file, "--json"],
      google({ email: "someone@example.com" }),
    )
    expect(failure(other.err).reason).toBe("profile.wrong-account")
    expect(failure(other.err).message).not.toContain("session start")
    const twice = await gcal(["second", "session", "start", "--client-file", file, "--json"])
    expect(failure(twice.err).reason).toBe("profile.same-account")
  })

  it("never prints, logs or records a token or the client secret", async () => {
    const { gcal } = harness()
    const file = clientFile()
    const results = [
      await gcal(
        ["--record", "personal", "session", "start", "--client-file", file, "--json"],
        google({ expiresIn: 1 }),
      ),
      await gcal(["--record", "personal", "session", "status", "--check", "--json"]),
      await gcal(
        ["--record", "personal", "session", "start", "--client-file", file, "--json"],
        google({ scope: "openid" }),
      ),
      await gcal(["--record", "personal", "runs", "list", "--limit", "20", "--json"]),
      await gcal(["--record", "personal", "session", "end", "--json"]),
    ]
    const printed = results.map(({ out, err }) => out + err).join("\n")
    const onDisk = filesUnder(tmpdir())
      .filter((path) => !path.startsWith(join(tmpdir(), "client-")) && statSync(path).size < 50_000_000)
      .map((path) => readFileSync(path).toString("latin1"))
      .join("\n")
    expect(printed).toContain("owner@example.com")
    expect(onDisk).toContain("--client-file")
    for (const marker of MARKERS) {
      expect(printed).not.toContain(marker)
      expect(onDisk).not.toContain(marker)
    }
  })

  it("prints the address instead of opening a browser with --no-browser", async () => {
    const { gcal, opened } = harness()
    const started = await gcal([
      "personal",
      "session",
      "start",
      "--no-browser",
      "--client-file",
      clientFile(),
      "--json",
    ])
    expect(started.code).toBe(0)
    expect(opened).toEqual([])
    expect(started.err).toContain("Open Google sign-in: https://accounts.google.com/o/oauth2/v2/auth?")
  })
})

describe("the account lookup", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("fetch failed")), "sign-in.lookup-unavailable"],
    ["a refusal", () => Promise.resolve(json({ error: "invalid_token" }, 401)), "sign-in.lookup-refused"],
    [
      "an unverified address",
      () => Promise.resolve(json({ email: "owner@example.com", email_verified: false })),
      "sign-in.no-email",
    ],
    ["no address", () => Promise.resolve(json({ sub: "1" })), "sign-in.no-email"],
  ])("refuses the sign-in on %s, and saves nothing", async (_case, userinfo, reason) => {
    const { gcal } = harness()
    const refused = await gcal(
      ["personal", "session", "start", "--client-file", clientFile(), "--json"],
      google({ userinfo }),
    )
    expect(failure(refused.err).reason).toBe(reason)
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "missing" })
  })

  it("status --check refuses a sign-in that now answers for another account", async () => {
    const { gcal } = harness()
    expect((await gcal(["personal", "session", "start", "--client-file", clientFile()])).code).toBe(0)
    const checked = await gcal(
      ["personal", "session", "status", "--check", "--json"],
      google({ email: "someone@example.com" }),
    )
    expect(failure(checked.err).reason).toBe("profile.wrong-account")
    expect(failure(checked.err).message).toMatch(/does not run it; to fix: gcal personal session start$/)
  })

  it("drops the old client secret when signing in again with a client that has none", async () => {
    const { gcal, env, keyring } = harness()
    expect((await gcal(["personal", "session", "start", "--client-file", clientFile()])).code).toBe(0)
    env.WCGCAL_GOOGLE_CLIENT_ID = "fixture-public-client"
    expect((await gcal(["personal", "session", "start"])).code).toBe(0)
    const saved = sessionStorage(env, "personal", keyring).read()
    expect(saved?.client).toEqual({ clientId: "fixture-public-client", source: "env" })
  })
})

describe("session status and end", () => {
  it("answers missing before a sign-in, and end says when nothing was signed in", async () => {
    const { gcal } = harness()
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toEqual({
      profile: "personal",
      state: "missing",
      verified: false,
    })
    expect(item((await gcal(["personal", "session", "end", "--json"])).out)).toMatchObject({ ended: false })
  })

  it("doctor gives the time and the zone in use, for an agent that plans from now", async () => {
    const { gcal } = harness()
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const before = Date.now()
    for (const argv of [["doctor", "--json"]]) {
      const { meta } = JSON.parse((await gcal(argv)).out)
      expect(meta).toMatchObject({ timezone: zone, now_local: expect.stringMatching(/[+-]\d{2}:\d{2}$/) })
      expect(Date.parse(meta.now)).toBeGreaterThanOrEqual(before)
      expect(Date.parse(meta.now)).toBe(Date.parse(meta.now_local))
    }
  })

  it("ends the sign-in but keeps the account the profile is", async () => {
    const { gcal, env } = harness()
    expect((await gcal(["personal", "session", "start", "--client-file", clientFile()])).code).toBe(0)
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({
      state: "saved",
      verified: false,
    })
    expect(item((await gcal(["personal", "session", "end", "--json"])).out)).toMatchObject({
      profile: "personal",
      ended: true,
    })
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "missing" })
    expect(savedAccount(env, "personal")).toBe("owner@example.com")
  })

  const fakeSystemKeyring = (entries: Map<string, string>) => {
    const spies = [
      vi
        .spyOn(systemKeyring, "get")
        .mockImplementation((service, account) => entries.get(`${service}/${account}`) ?? null),
      vi.spyOn(systemKeyring, "set").mockImplementation((service, account, secret) => {
        entries.set(`${service}/${account}`, secret)
      }),
      vi
        .spyOn(systemKeyring, "delete")
        .mockImplementation((service, account) => entries.delete(`${service}/${account}`)),
      vi.spyOn(process.stderr, "write").mockReturnValue(true),
    ]
    return () => {
      for (const spy of spies) spy.mockRestore()
    }
  }
  const OWNER_ENTRY = "gcal-cli/oauth:google:personal"
  const SIGN_IN = {
    tokens: { accessToken: ACCESS, refreshToken: REFRESH, expiresAt: Date.now() + 3_600_000, scopes: [] },
    client: { clientId: "fixture-client.apps" },
  }
  /** The owner's entry as gcal saves it: written in a moved run, then moved under the shared service. */
  const withOwnerSignIn = (entries: Map<string, string>, env: NodeJS.ProcessEnv) => {
    sessionStorage(env, "personal").write(SIGN_IN)
    const [key, value] = [...entries].find(([one]) => one !== OWNER_ENTRY) ?? []
    if (!key || !value) throw new Error("the moved run saved no sign-in")
    entries.delete(key)
    entries.set(OWNER_ENTRY, value)
  }

  it("in a run with moved folders, end keeps the owner's keyring sign-in and says the run still reads it", async () => {
    const entries = new Map<string, string>()
    const restore = fakeSystemKeyring(entries)
    try {
      const { gcal, env } = harness(systemKeyring)
      withOwnerSignIn(entries, env)
      const ended = await gcal(["personal", "session", "end", "--json"])
      expect(item(ended.out)).toMatchObject({ profile: "personal", ended: false })
      expect(item(ended.out).why).toContain("still reads it")
      expect([...entries.keys()]).toEqual([OWNER_ENTRY])
    } finally {
      restore()
    }
  })

  it("a sign-in in a run with moved folders goes to the run's own entry, which end removes", async () => {
    const entries = new Map<string, string>()
    const restore = fakeSystemKeyring(entries)
    try {
      const { gcal, env } = harness(systemKeyring)
      withOwnerSignIn(entries, env)
      const owner = entries.get(OWNER_ENTRY)
      sessionStorage(env, "personal").write(SIGN_IN)
      expect(entries.size).toBe(2)
      expect(entries.get(OWNER_ENTRY)).toBe(owner)
      const ended = await gcal(["personal", "session", "end", "--json"])
      expect(item(ended.out)).toMatchObject({ ended: false })
      expect(item(ended.out).why).toContain("still reads it")
      expect([...entries.keys()]).toEqual([OWNER_ENTRY])
      expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "saved" })
    } finally {
      restore()
    }
  })

  it("records each session run with its account lookup", async () => {
    const { gcal } = harness()
    await gcal(["--record", "personal", "session", "start", "--client-file", clientFile(), "--json"])
    await gcal(["--record", "personal", "session", "status", "--check", "--json"])
    await gcal(["--record", "personal", "session", "end", "--json"])
    const runs = JSON.parse((await gcal(["personal", "runs", "list", "--json"])).out).items as {
      command: string
      status: string
      requests: number
      operations: string[]
    }[]
    const of = (command: string) => runs.find((run) => run.command === command)
    expect(of("session start")).toMatchObject({ status: "success", operations: ["GET /v1/userinfo"] })
    expect(of("session status")).toMatchObject({ status: "success", requests: 1, operations: ["GET /v1/userinfo"] })
  })

  it("reads a keyring sign-in saved before the sign-in file existed, without a new sign-in", async () => {
    const entry = {
      version: 1,
      provider: "google",
      clientId: "fixture-client.apps",
      accessToken: ACCESS,
      refreshToken: REFRESH,
      expiresAt: Date.now() + 3_600_000,
      scopes: GRANTED.split(" "),
      clientSecret: SECRET,
    }
    const keyring = memoryKeyring({ "gcal-cli:oauth:google:personal": JSON.stringify(entry) })
    const { gcal } = harness(keyring, "default")
    const status = await gcal(["personal", "session", "status", "--check", "--json"])
    expect(item(status.out)).toMatchObject({ state: "saved", account: "owner@example.com", verified: true })
  })

  it("with no keyring and no sign-in file, status and end name the unreachable keyring", async () => {
    const { gcal } = harness(brokenKeyring("Platform failure: DBus error: Failed to connect to socket"), "default")
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
    for (const check of [[], ["--check"]]) {
      const status = await gcal(["personal", "session", "status", ...check, "--json"])
      expect(status.code).not.toBe(0)
      expect(failure(status.err)).toMatchObject({ reason: "keyring.unreachable" })
      expect(failure(status.err).message).toContain("log out and back in")
    }
    // Saying "nothing to end" here would leave a keyring sign-in the owner believes is gone.
    const ended = await gcal(["personal", "session", "end", "--json"])
    stderr.mockRestore()
    expect(ended.code).not.toBe(0)
    expect(failure(ended.err)).toMatchObject({ reason: "keyring.unreachable" })
  })

  it("refuses --check offline", async () => {
    const { gcal } = harness()
    expect((await gcal(["personal", "session", "start", "--client-file", clientFile()])).code).toBe(0)
    const refused = await gcal(["--offline", "personal", "session", "status", "--check", "--json"])
    expect(failure(refused.err).reason).toBe("offline.refused")
  })
})

describe("session list", () => {
  const items = (text: string) => JSON.parse(text).items

  it("lists every profile with whether it holds a sign-in, without a profile and without picking one", async () => {
    const { gcal, env } = harness()
    writeFileSync(join(env.WCGCAL_CONFIG_DIR ?? "", "config.json"), JSON.stringify({ profiles: { work: {} } }))
    expect(items((await gcal(["session", "list", "--json"])).out)).toEqual([
      { profile: "work", signed_in: false, state: "missing" },
    ])
    expect((await gcal(["personal", "session", "start", "--client-file", clientFile()])).code).toBe(0)
    expect(items((await gcal(["session", "list", "--json"])).out)).toEqual([
      { profile: "personal", signed_in: true, state: "saved" },
      { profile: "work", signed_in: false, state: "missing" },
    ])
    expect((await gcal(["personal", "session", "end"])).code).toBe(0)
    expect(items((await gcal(["session", "list", "--json"])).out)).toContainEqual({
      profile: "personal",
      signed_in: false,
      state: "missing",
    })
  })
})

describe("the Google client", () => {
  it("is WireCat's app from cli-core's constants when neither a client file nor the environment names one", () => {
    const client = googleClient({})
    expect(client.clientId).toMatch(/\.apps\.googleusercontent\.com$/)
    expect(client.clientSecret).toBeTruthy()
    expect(client.source).toBe("constants")
  })

  it("signs in with WireCat's app and no client file or environment, and doctor says so", async () => {
    const { gcal, env } = harness()
    delete env.WCGCAL_GOOGLE_CLIENT_ID
    delete env.WCGCAL_GOOGLE_CLIENT_SECRET
    const wirecat = googleClient({})
    const fake = google()

    expect((await gcal(["personal", "session", "start", "--json"], fake)).code).toBe(0)
    const exchanged = new URLSearchParams(fake.requests[0]?.body)
    expect([exchanged.get("client_id"), exchanged.get("client_secret")]).toEqual([
      wirecat.clientId,
      wirecat.clientSecret,
    ])
    expect(item((await gcal(["doctor", "--json"])).out).oauth_client).toEqual({
      client: "wirecat",
      source: "constants",
    })
  })

  it("loses to the owner's client file and to WCGCAL_GOOGLE_CLIENT_ID", () => {
    expect(googleClient({}, { file: clientFile() }).clientId).toBe("fixture-client.apps")
    expect(googleClient({ WCGCAL_GOOGLE_CLIENT_ID: "own" })).toEqual({ clientId: "own", source: "env" })
  })

  it("reads the environment, and refuses a secret without an id", () => {
    expect(googleClient({ WCGCAL_GOOGLE_CLIENT_ID: "id", WCGCAL_GOOGLE_CLIENT_SECRET: SECRET })).toEqual({
      clientId: "id",
      clientSecret: SECRET,
      source: "env",
    })
    expect(() => googleClient({ WCGCAL_GOOGLE_CLIENT_SECRET: SECRET })).toThrow(
      expect.objectContaining({ details: { reason: "sign-in.secret-without-id" } }),
    )
  })

  it("takes --client-id, then WCGCAL_GOOGLE_CLIENT_ID, then the profile's google_client_id, then the defaults'", async () => {
    const { gcal, env, opened } = harness()
    for (const name of ["WCGCAL_GOOGLE_CLIENT_ID", "CLAUDECODE", "AI_AGENT", "CODEX_THREAD_ID", "CODEX_SANDBOX"])
      delete env[name]
    env.WCGCAL_GOOGLE_CLIENT_SECRET = SECRET
    const fake = google()
    const signedInWith = async (argv: string[] = [], extra: NodeJS.ProcessEnv = {}) => {
      Object.assign(env, extra)
      expect((await gcal(["personal", "session", "start", "--json", ...argv], fake)).code).toBe(0)
      for (const name of Object.keys(extra)) delete env[name]
      return new URL(opened.at(-1) ?? "").searchParams.get("client_id")
    }
    expect((await gcal(["config", "set", "--defaults", "google_client_id", "defaults.apps"])).code).toBe(0)
    expect(await signedInWith()).toBe("defaults.apps")
    expect((await gcal(["personal", "config", "set", "google_client_id", "profile.apps"])).code).toBe(0)
    expect(await signedInWith()).toBe("profile.apps")
    expect(await signedInWith([], { WCGCAL_GOOGLE_CLIENT_ID: "env.apps" })).toBe("env.apps")
    expect(await signedInWith(["--client-id", "flag.apps"], { WCGCAL_GOOGLE_CLIENT_ID: "env.apps" })).toBe("flag.apps")
    const exchange = fake.requests.findLast(({ url }) => url === "https://oauth2.googleapis.com/token")
    expect(new URLSearchParams(exchange?.body).get("client_secret")).toBe(SECRET)
    expect(item((await gcal(["doctor", "--json"])).out).oauth_client).toEqual({ client: "own", source: "config" })
  })

  it("warns before the browser when the owner's app has no secret, and refuses google_client_id to an agent", async () => {
    const { gcal, env } = harness()
    for (const name of ["WCGCAL_GOOGLE_CLIENT_ID", "WCGCAL_GOOGLE_CLIENT_SECRET"]) delete env[name]
    const started = await gcal(["personal", "session", "start", "--client-id", "flag.apps", "--json"])
    expect(started.err).toContain("set WCGCAL_GOOGLE_CLIENT_SECRET")
    expect((await gcal(["personal", "session", "start", "--json"])).err).not.toContain("WCGCAL_GOOGLE_CLIENT_SECRET")
    env.AI_AGENT = "claude"
    const refused = await gcal(["config", "set", "--defaults", "google_client_id", "agent.apps", "--json"])
    expect(refused.code).not.toBe(0)
    expect(failure(refused.err).code).toBe("permission_error")
  })

  it.skipIf(process.platform === "win32")("refuses a client file other users can read", () => {
    expect(() => googleClient({}, { file: clientFile(0o644) })).toThrow(/chmod 600/)
  })

  it("refuses a file that is not a Desktop client, without quoting it", () => {
    const file = clientFile()
    writeFileSync(file, JSON.stringify({ web: { client_secret: SECRET } }))
    expect(() => googleClient({}, { file })).toThrow(/^could not read a Desktop app OAuth client JSON[^{]*$/)
  })
})

describe("session start --credential-storage file", () => {
  const noKeyring: KeyringStore = {
    get: () => {
      throw new Error("no keyring here")
    },
    set: () => {
      throw new Error("no keyring here")
    },
    delete: () => {
      throw new Error("no keyring here")
    },
  }

  it("falls back to the private file without asking and warns once where no keyring works", async () => {
    const { gcal, env } = harness(noKeyring)
    const started = await gcal(["personal", "session", "start", "--client-file", clientFile(), "--json"])
    const warnings = started.err.split("\n").filter((line) => line.includes("could not reach the OS keyring"))
    expect(started.code).toBe(0)
    expect(item(started.out)).toMatchObject({ signed_in: true })
    expect(storageOf(env, "personal")).toBe("file")
    expect(warnings).toHaveLength(1)
    expect(JSON.parse(readFileSync(join(env.WCGCAL_CONFIG_DIR ?? "", "credentials.json"), "utf8"))).toHaveProperty([
      "oauth:google:personal",
    ])
    expect(item((await gcal(["personal", "session", "status", "--json"])).out)).toMatchObject({ state: "saved" })
  })

  it("names the unreachable keyring for each profile of a run over several", async () => {
    const { gcal, env } = harness(noKeyring)
    writeFileSync(
      join(env.WCGCAL_CONFIG_DIR ?? "", "config.json"),
      JSON.stringify({ profiles: { home: {}, work: {} } }),
    )
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
    const listed = await gcal(["session", "list", "--json"])
    stderr.mockRestore()
    expect(listed.code).toBe(0)
    const items = JSON.parse(listed.out).items as { signed_in: unknown; state: string }[]
    expect(items.length).toBeGreaterThan(1)
    for (const entry of items) expect(entry).toMatchObject({ signed_in: null, state: "unknown" })
  })

  it("keeps the sign-in in a private file under the config folder when asked", async () => {
    const { gcal, env } = harness(noKeyring)
    const fake = google()
    const start = ["personal", "session", "start", "--client-file", clientFile(), "--json"]
    const started = await gcal([...start, "--credential-storage", "file"], fake)
    expect(started.code).toBe(0)
    expect(item(started.out)).toMatchObject({ signed_in: true })
    const file = join(env.WCGCAL_CONFIG_DIR ?? "", "credentials.json")
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty(["oauth:google:personal"])
    const status = await gcal(["personal", "session", "status", "--check", "--json"], fake)
    expect(item(status.out)).toMatchObject({ state: "saved", verified: true })
    expect(storageOf(env, "personal")).toBe("file")
    expect(item((await gcal(["doctor", "--json"])).out).credential_file).toEqual({
      path: file,
      found: true,
      profiles: ["personal"],
      private: true,
    })
    const ended = await gcal(["personal", "session", "end", "--json"])
    expect(ended.code).toBe(0)
    expect(ended.err.split("\n").filter((line) => line.includes("could not reach the OS keyring"))).toHaveLength(1)
    expect(existsSync(file)).toBe(false)
  })

  it("moves the sign-in back to the keyring on the next keyring sign-in", async () => {
    const { gcal, env } = harness()
    const fake = google()
    const start = ["personal", "session", "start", "--client-file", clientFile(), "--json"]
    expect((await gcal([...start, "--credential-storage", "file"], fake)).code).toBe(0)
    expect(storageOf(env, "personal")).toBe("file")
    expect((await gcal(start, fake)).code).toBe(0)
    expect(existsSync(join(env.WCGCAL_CONFIG_DIR ?? "", "credentials.json"))).toBe(false)
    expect(storageOf(env, "personal")).toBe("keyring")
  })

  it("refuses a storage it does not know", async () => {
    const { gcal } = harness()
    const refused = await gcal(["personal", "session", "start", "--credential-storage", "cloud", "--json"])
    expect(failure(refused.err).code).toBe("validation_error")
  })
})

describe("the sign-in file an older gcal kept in the state folder", () => {
  const folders = () => {
    const root = mkdtempSync(join(tmpdir(), "sign-in-file-"))
    const env = { WCGCAL_CONFIG_DIR: join(root, "config"), WCGCAL_STATE_DIR: join(root, "state") }
    mkdirSync(env.WCGCAL_STATE_DIR)
    const old = join(env.WCGCAL_STATE_DIR, "credentials.json")
    writeFileSync(old, "{}", { mode: 0o600 })
    return { env, old, current: join(env.WCGCAL_CONFIG_DIR, "credentials.json") }
  }

  it("moves once to the config folder", () => {
    const { env, old, current } = folders()
    moveOldSignInFile(env, false)
    expect(existsSync(old)).toBe(false)
    expect(readFileSync(current, "utf8")).toBe("{}")
    if (process.platform !== "win32") expect(statSync(current).mode & 0o777).toBe(0o600)
  })

  it("stays where it is in a run with moved folders, and never replaces a file already in the config folder", () => {
    const { env, old, current } = folders()
    moveOldSignInFile(env)
    expect(existsSync(old)).toBe(true)
    expect(existsSync(current)).toBe(false)
    mkdirSync(env.WCGCAL_CONFIG_DIR)
    writeFileSync(current, "[]")
    moveOldSignInFile(env, false)
    expect(readFileSync(current, "utf8")).toBe("[]")
    expect(existsSync(old)).toBe(true)
  })
})
