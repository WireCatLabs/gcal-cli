import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isCliError, memoryKeyring } from "@wirecat/cli-base"
import { knownPermissionKeys, rememberAccount } from "@wirecat/cli-core"
import { describe, expect, it, vi } from "vitest"
import { apiMethods } from "./api-methods.js"
import { permissions, RETIRED_PERMISSION_KEYS } from "./config.js"
import { CALENDAR_READ_SCOPE, sessionStorage } from "./google.js"
import { googleApi } from "./google-api.js"
import { ACLS_SCOPE, EVENTS_SCOPE } from "./grants.js"
import { IDENTITY } from "./identity.js"
import { createProgram, run } from "./program.js"
import { mcpClient } from "./testing/mcp.js"

const ACCESS = "fixture-access-token-4Rt9"
const REFRESH = "fixture-refresh-token-8Wq2"
const REFRESHED = "fixture-refreshed-token-6Jc3"
const SECRET = "fixture-client-secret-2Hn6"
const MARKERS = [ACCESS, REFRESH, REFRESHED, SECRET]
const HOLIDAYS = "en.example#holiday@group.v.calendar.google.com"
const CALENDAR = "https://www.googleapis.com/calendar/v3/"
const ACLS = ACLS_SCOPE

// Shapes from the Calendar API reference (Events: list, FreeBusy: query); every value is made up.
const EVENTS = {
  kind: "calendar#events",
  summary: "Example calendar",
  items: [
    {
      kind: "calendar#event",
      id: "evtfixture1",
      status: "confirmed",
      summary: "Example planning",
      start: { dateTime: "2026-11-02T10:00:00Z" },
      end: { dateTime: "2026-11-02T11:00:00Z" },
    },
  ],
  nextPageToken: "page-fixture-2",
}
const FREE_BUSY = {
  kind: "calendar#freeBusy",
  timeMin: "2026-11-02T00:00:00Z",
  timeMax: "2026-11-03T00:00:00Z",
  calendars: { primary: { busy: [{ start: "2026-11-02T10:00:00Z", end: "2026-11-02T11:00:00Z" }] } },
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

type Answer = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>
const google = (answer: Answer = () => json(EVENTS)) => {
  const requests: { url: URL; method: string; authorization: string | null; body: string }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    requests.push({
      url,
      method: init?.method ?? "GET",
      authorization: new Headers(init?.headers).get("authorization"),
      body: String(init?.body ?? ""),
    })
    return answer(url, init)
  })
  return { fetch, requests }
}

const harness = (
  scopes: string[] = ["openid", "email", CALENDAR_READ_SCOPE],
  extra: NodeJS.ProcessEnv = {},
  expiresAt = Date.now() + 3_600_000,
) => {
  const keyring = memoryKeyring()
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    WCGCAL_CONFIG_DIR: mkdtempSync(join(tmpdir(), "config-")),
    WCGCAL_STATE_DIR: mkdtempSync(join(tmpdir(), "state-")),
    ...extra,
  }
  sessionStorage(env, "personal", keyring).write({
    tokens: { accessToken: ACCESS, refreshToken: REFRESH, expiresAt, scopes },
    client: { clientId: "fixture-client.apps", clientSecret: SECRET },
  })
  const asked: string[] = []
  const gcal = async (argv: string[], fake = google(), answer?: string) => {
    const out: string[] = []
    const err: string[] = []
    const code = await run(argv, {
      streams: { data: (text) => out.push(text), diagnostic: (text) => err.push(text) },
      tty: false,
      env,
      keyring,
      fetch: fake.fetch,
      ...(answer === undefined
        ? {}
        : {
            answer: (question: string) => {
              asked.push(question)
              return answer
            },
          }),
    })
    return { code, out: out.join("\n"), err: err.join("\n") }
  }
  return { gcal, env, keyring, asked }
}

const answerOf = (text: string) => JSON.parse(text)
const failure = (err: string) => JSON.parse(err.trim().split("\n").at(-1) ?? "").error
const toCalendar = <T extends { url: URL }>(requests: T[]) =>
  requests.filter(({ url }) => url.href.startsWith(CALENDAR))

describe("api list and show", () => {
  it("lists every generated method with a scope, and none of the webhook or sharing methods", async () => {
    const { gcal } = harness()
    const { items } = answerOf((await gcal(["api", "list", "--json"])).out)
    expect(items).toHaveLength(27)
    expect(items.map((item: { name: string }) => item.name)).not.toContainEqual(
      expect.stringMatching(/\.watch$|^calendar\.channels\.|^calendar\.acl\./),
    )
    const byName = Object.fromEntries(items.map((item: { name: string }) => [item.name, item]))
    expect(byName["calendar.freebusy.query"]).toMatchObject({ mutates: false, scope: CALENDAR_READ_SCOPE })
    expect(byName["calendar.calendars.clear"]).toMatchObject({ mutates: true, destructive: true })
    expect(byName["calendar.calendars.transferOwnership"]).toMatchObject({ destructive: true })
    expect(apiMethods().filter((method) => !method.scope)).toEqual([])
  })

  it("shows a method's request schema without calling Google", async () => {
    const { gcal } = harness()
    const fake = google()
    const shown = answerOf((await gcal(["api", "show", "calendar.events.insert", "--json"], fake)).out).item
    expect(shown.operation.id).toBe("calendar.events.insert")
    expect(shown.request_schema.$ref).toBe("#/$defs/CalendarEvent")
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("refuses a method it does not know", async () => {
    const { gcal } = harness()
    const refused = await gcal(["api", "show", "calendar.events.watch", "--json"])
    expect(failure(refused.err)).toMatchObject({
      reason: "api.unknown-method",
      message: "unknown Google Calendar method; run gcal api list",
    })
  })
})

describe("reading through the API", () => {
  it("runs a generated read: the id stays in its path segment and the token only in the header", async () => {
    const { gcal } = harness()
    const fake = google()
    const listed = await gcal(
      [
        "personal",
        "api",
        "calendar-events-list",
        "--calendar-id",
        HOLIDAYS,
        "--event-types",
        "default,focusTime",
        "--json",
      ],
      fake,
    )
    expect(listed.code).toBe(0)
    expect(answerOf(listed.out).item).toMatchObject({
      next_page_token: "page-fixture-2",
      items: [{ id: "evtfixture1" }],
    })
    const [request] = toCalendar(fake.requests)
    expect(request?.url.pathname).toBe(`/calendar/v3/calendars/${encodeURIComponent(HOLIDAYS)}/events`)
    expect(request?.url.searchParams.getAll("eventTypes")).toEqual(["default", "focusTime"])
    expect(request?.authorization).toBe(`Bearer ${ACCESS}`)
    expect(request?.url.href).not.toContain(ACCESS)
  })

  it("refuses an empty, . or .. id, which would move the request to another endpoint, and sends nothing", async () => {
    const { gcal } = harness()
    const fake = google()
    for (const id of ["", ".", ".."]) {
      const refused = await gcal(
        ["personal", "api", "calendar-events-get", "--calendar-id", "primary", "--event-id", id, "--json"],
        fake,
      )
      expect([id, refused.code]).toEqual([id, 2])
      expect(refused.err).toContain(id === "" ? "input.invalid" : "api.bad-path-id")
    }
    expect(toCalendar(fake.requests)).toEqual([])
  })

  it("calls freebusy.query as a read, with no --allow-writes", async () => {
    const { gcal } = harness()
    const fake = google(() => json(FREE_BUSY))
    const body = { timeMin: FREE_BUSY.timeMin, timeMax: FREE_BUSY.timeMax, items: [{ id: "primary" }] }
    const asked = await gcal(
      ["personal", "api", "call", "calendar.freebusy.query", "--body", JSON.stringify(body), "--json"],
      fake,
    )
    expect(asked.code).toBe(0)
    expect(answerOf(asked.out).item.calendars.primary.busy).toHaveLength(1)
    expect(toCalendar(fake.requests)[0]).toMatchObject({ method: "POST", body: JSON.stringify(body) })
  })

  it("has no method that reads or changes who can see a calendar, even for a sign-in that holds calendar.acls", async () => {
    const { gcal } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE, ACLS])
    const fake = google(() => json({ kind: "calendar#aclRule", id: "user:a@example.com", role: "reader" }))
    const body = JSON.stringify({ role: "reader", scope: { type: "user", value: "a@example.com" } })
    const params = '{"calendarId":"primary"}'
    for (const method of ["list", "get", "insert", "update", "patch", "delete", "watch"]) {
      const called = await gcal(
        ["personal", "api", "call", `calendar.acl.${method}`, "--params", params, "--body", body, "--yes", "--json"],
        fake,
      )
      expect(failure(called.err)).toMatchObject({ reason: "api.unknown-method" })
    }
    const command = await gcal(["personal", "api", "calendar-acl-list", "--calendar-id", "primary", "--json"], fake)
    expect(command.code).not.toBe(0)
    expect((await gcal(["api", "list", "--json"])).out).not.toContain("calendar.acl")
    expect(fake.fetch).not.toHaveBeenCalled()
    const events = await gcal(
      ["personal", "api", "calendar-events-list", "--calendar-id", "primary", "--json"],
      google(() => json({ kind: "calendar#events", items: [] })),
    )
    expect(events.code, events.err).toBe(0)
  })

  it("refuses an answer that does not match the API contract", async () => {
    const { gcal } = harness()
    const refused = await gcal(
      ["personal", "api", "calendar-events-list", "--calendar-id", "primary", "--json"],
      google(() => json({ items: "not a list" })),
    )
    expect(failure(refused.err).code).toBe("invalid_response")
  })

  it("says to sign in when the profile has none", async () => {
    const { gcal } = harness()
    const refused = await gcal(["other", "api", "calendar-colors-get", "--json"])
    expect(failure(refused.err)).toMatchObject({ code: "not_found", reason: "profile.unknown" })
    expect(failure(refused.err).message).toContain("gcal other session start")
  })

  it.each([
    [401, {}, {}, { code: "authentication_error", reason: "oauth.expired" }],
    [
      403,
      { error: { errors: [{ reason: "insufficientPermissions" }], status: "PERMISSION_DENIED" } },
      {},
      { code: "permission_error", reason: "oauth.scope-missing" },
    ],
    [
      403,
      { error: { errors: [{ reason: "accessNotConfigured" }] } },
      {},
      { code: "configuration_error", reason: "api.disabled" },
    ],
    [429, { error: { errors: [{ reason: "rateLimitExceeded" }] } }, { "retry-after": "7" }, { code: "rate_limited" }],
    [
      403,
      { error: { errors: [{ reason: "quotaExceeded" }] } },
      {},
      { code: "rate_limited", reason: "provider.usage-limit", retry: { safe: false } },
    ],
    [
      403,
      { error: { errors: [{ reason: "forbiddenForNonOrganizer" }] } },
      {},
      { code: "permission_error", reason: "event.organizer-only" },
    ],
    [404, { error: { errors: [{ reason: "notFound" }] } }, {}, { code: "not_found" }],
    [503, {}, {}, { code: "provider_unavailable" }],
  ])("maps Google's HTTP %i to a WireCat error", async (status, body, headers, expected) => {
    const { gcal } = harness()
    const refused = await gcal(
      ["personal", "api", "calendar-events-get", "--calendar-id", "primary", "--event-id", "evtfixture1", "--json"],
      google(() => json(body, status, headers)),
    )
    expect(failure(refused.err)).toMatchObject(expected)
    if (status === 429) expect(failure(refused.err).retry).toMatchObject({ safe: true, after_ms: 7000 })
  })
})

describe("checking a request before it leaves", () => {
  it.each([
    [["calendar.nothing.here"], "api.unknown-method unknown Google Calendar method; run gcal api list"],
    [["calendar.events.list", "--params", '{"calendarId":"primary","noSuchParameter":1}'], "unknown or unsupported"],
    [["calendar.events.list", "--params", "{}"], "required API parameter: calendarId"],
    [["calendar.events.list", "--params", '{"calendarId":"primary","alt":"media"}'], "--alt is one of json"],
    [["calendar.events.list", "--params", '{"calendarId":"primary","callback":"cb"}'], "unknown or unsupported"],
    [["calendar.events.list", "--params", '{"calendarId":{"nested":true}}'], "scalar values"],
    [["calendar.events.list", "--params", '{"calendarId":"primary"}', "--body", "{}"], "does not accept a JSON body"],
  ])("refuses api call %j without a request", async (args, problem) => {
    const { gcal } = harness()
    const fake = google()
    const refused = failure((await gcal(["personal", "api", "call", ...args, "--json"], fake)).err)
    expect(refused.code).toBe("validation_error")
    expect(`${refused.reason} ${refused.message}`).toContain(problem)
    expect(toCalendar(fake.requests)).toEqual([])
  })

  it("reads Google's ErrorInfo detail, and refuses an answer that is not JSON", async () => {
    const { gcal } = harness()
    const colors = ["personal", "api", "calendar-colors-get", "--json"]
    const disabled = {
      error: {
        status: "PERMISSION_DENIED",
        details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED" }],
      },
    }
    expect(
      failure(
        (
          await gcal(
            colors,
            google(() => json(disabled, 403)),
          )
        ).err,
      ).reason,
    ).toBe("api.disabled")
    const html = google(
      () => new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html" } }),
    )
    expect(failure((await gcal(colors, html)).err).code).toBe("invalid_response")
  })

  it("answers an empty 204 as null", async () => {
    const api = googleApi({
      fetch: async () => new Response(null, { status: 204 }),
      scopes: () => ["https://www.googleapis.com/auth/calendar"],
      accessToken: async () => ACCESS,
    })
    expect(await api.call("calendar.events.delete", { calendarId: "primary", eventId: "evtfixture1" })).toBeNull()
  })
})

describe("writes", () => {
  it("asks before a delete: --yes or a yes goes ahead, a no or nobody to answer does not", async () => {
    const { gcal } = harness()
    const fake = google()
    const remove = ["personal", "api", "call", "calendar.calendarList.delete", "--params", '{"calendarId":"team"}']
    const unasked = failure((await gcal([...remove, "--json"], fake)).err)
    expect(unasked).toMatchObject({
      code: "confirmation_required",
      details: { permission: "api.calendar.calendarList.delete" },
    })
    expect((await gcal(remove, fake, "n")).err).toContain("the answer was no")
    expect(failure((await gcal([...remove, "--yes", "--json"], fake)).err).reason).toBe("oauth.scope-missing")
    expect((await gcal(remove, fake, "y")).err).toContain("Google permission gcal does not ask for")
    expect(toCalendar(fake.requests)).toEqual([])
  })

  it("denies emptying, deleting or giving a calendar away until the owner allows it", async () => {
    const { gcal } = harness()
    const clear = ["personal", "api", "call", "calendar.calendars.clear", "--params", '{"calendarId":"primary"}']
    expect(failure((await gcal([...clear, "--yes", "--json"])).err)).toMatchObject({
      code: "permission_error",
      details: { permission: "api.calendar.calendars.clear" },
    })
    const give = [
      ...["personal", "api", "calendar-calendars-transfer-ownership", "--calendar-id", "team@example.com"],
      "--use-admin-access",
      "true",
    ]
    const given = failure((await gcal([...give, "--new-data-owner", "a@example.com", "--yes", "--json"])).err)
    expect(given).toMatchObject({
      code: "permission_error",
      details: { permission: "api.calendar.calendars.transferOwnership" },
    })
    const deleted = ["personal", "api", "calendar-calendars-delete", "--calendar-id", "team@example.com", "--yes"]
    expect(failure((await gcal([...deleted, "--json"])).err)).toMatchObject({
      code: "permission_error",
      details: { permission: "api.calendar.calendars.delete" },
    })
    expect(
      (await gcal(["personal", "config", "set", "permissions.api.calendar.calendars.transferOwnership", "ask"])).code,
    ).toBe(0)
    const allowed = failure((await gcal([...give, "--new-data-owner", "a@example.com", "--yes", "--json"])).err)
    expect(allowed.reason).toBe("oauth.scope-missing")
    expect(allowed.message).toContain("calendar.calendars")
    expect((await gcal(["personal", "config", "set", "permissions.api", "allow"])).code).toBe(0)
    expect(failure((await gcal([...clear, "--yes", "--json"])).err).code).toBe("permission_error")
    expect((await gcal(["personal", "config", "set", "permissions.api.calendar.calendars.clear", "ask"])).code).toBe(0)
    expect(failure((await gcal([...clear, "--yes", "--json"])).err).reason).toBe("oauth.scope-missing")
  })

  it("allows an ordinary change, asks for a delete, and denies emptying, deleting or giving a calendar away", () => {
    expect(Object.keys(permissions.defaults).filter((key) => /acl|sharing/.test(key))).toEqual([])
    for (const method of ["clear", "delete", "transferOwnership"])
      expect(permissions.defaults[`api.calendar.calendars.${method}`]).toBe("deny")
    expect(permissions.defaults["api.calendar.events.delete"]).toBe("ask")
    expect(permissions.defaults["api.calendar.calendarList.delete"]).toBe("ask")
    for (const key of ["calendars.patch", "events.insert", "events.patch", "events.move", "events.quickAdd"])
      expect(permissions.defaults[`api.calendar.${key}`]).toBeUndefined()
  })

  it("refuses giving a calendar away under api deny, before any request", async () => {
    const { gcal } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
    const fake = google()
    expect((await gcal(["personal", "config", "set", "permissions.api", "deny"])).code).toBe(0)
    const give = [
      ...["personal", "api", "calendar-calendars-transfer-ownership", "--calendar-id", "team@example.com"],
      "--use-admin-access",
      "true",
    ]
    const given = await gcal([...give, "--new-data-owner", "a@example.com", "--yes", "--json"], fake)
    expect(failure(given.err).code).toBe("permission_error")
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  describe("calendars people: free/busy sharing", () => {
    const SHARING = [CALENDAR_READ_SCOPE, EVENTS_SCOPE, ACLS_SCOPE]
    const rule = (email: string, role: string) => ({
      kind: "calendar#aclRule",
      etag: '"1"',
      id: `user:${email}`,
      role,
      scope: { type: "user", value: email },
    })
    const acl = (...items: unknown[]) => ({ kind: "calendar#acl", etag: '"2"', items })
    /** Google's acl endpoints: list answers the rules, insert echoes the rule it made, delete answers 204. */
    const sharingGoogle = (rules: unknown[]) =>
      google((_url, init) => {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body))
          return json(rule(body.scope.value, body.role))
        }
        if (init?.method === "DELETE") return new Response(null, { status: 204 })
        return json(acl(...rules))
      })
    const add = ["personal", "calendars", "people", "add", "primary", "anna@example.com", "--json"]
    const allow = (gcal: ReturnType<typeof harness>["gcal"], verb: string) =>
      gcal(["personal", "config", "set", `permissions.calendars.people.${verb}`, "allow"])

    it("refuses add and remove by default, with the line that allows each, before any request", async () => {
      const { gcal } = harness(["openid", "email", ...SHARING])
      const fake = sharingGoogle([])
      for (const verb of ["add", "remove"]) {
        const refused = failure(
          (
            await gcal(
              add.map((word) => (word === "add" ? verb : word)),
              fake,
            )
          ).err,
        )
        expect(refused.code).toBe("permission_error")
        expect(refused.message).toContain(`gcal personal config set permissions.calendars.people.${verb} allow`)
      }
      expect(fake.fetch).not.toHaveBeenCalled()
    })

    it("once allowed, shares free/busy only, and says so when the person already has it", async () => {
      const { gcal } = harness(["openid", "email", ...SHARING])
      expect((await allow(gcal, "add")).code).toBe(0)
      const fake = sharingGoogle([rule("me@example.com", "owner")])
      const shared = await gcal(add, fake)
      expect(shared.code).toBe(0)
      expect(answerOf(shared.out).item).toMatchObject({
        who: "anna@example.com",
        role: "freeBusyReader",
        changed: true,
      })
      const insert = fake.requests.find(({ method }) => method === "POST")
      expect(JSON.parse(insert?.body ?? "")).toEqual({
        role: "freeBusyReader",
        scope: { type: "user", value: "anna@example.com" },
      })
      expect(insert?.url.pathname).toBe("/calendar/v3/calendars/primary/acl")
      expect(insert?.url.searchParams.get("sendNotifications")).toBe("true")

      const again = sharingGoogle([rule("Anna@example.com", "freeBusyReader")])
      expect(answerOf((await gcal(add, again)).out).item).toMatchObject({ changed: false })
      expect(again.requests.map(({ method }) => method)).toEqual(["GET"])
    })

    it("never lowers or raises another role, and never removes one", async () => {
      const { gcal } = harness(["openid", "email", ...SHARING])
      await allow(gcal, "add")
      await allow(gcal, "remove")
      const fake = sharingGoogle([rule("anna@example.com", "writer")])
      for (const verb of ["add", "remove"]) {
        const refused = failure(
          (
            await gcal(
              add.map((word) => (word === "add" ? verb : word)),
              fake,
            )
          ).err,
        )
        expect(refused).toMatchObject({ code: "validation_error", reason: "sharing.other-role" })
        expect(refused.message).toContain("writer")
      }
      expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET"])
    })

    it("removes the free/busy rule by the id Google gave it", async () => {
      const { gcal } = harness(["openid", "email", ...SHARING])
      await allow(gcal, "remove")
      const fake = sharingGoogle([rule("anna@example.com", "freeBusyReader")])
      const removed = await gcal(
        add.map((word) => (word === "add" ? "remove" : word)),
        fake,
      )
      expect(answerOf(removed.out).item).toMatchObject({ who: "anna@example.com", changed: true })
      const sent = fake.requests.find(({ method }) => method === "DELETE")
      expect(sent?.url.pathname).toBe("/calendar/v3/calendars/primary/acl/user%3Aanna%40example.com")
    })

    it("at ask, shares only after the owner says yes at a terminal", async () => {
      const { gcal, asked } = harness(["openid", "email", ...SHARING])
      await gcal(["personal", "config", "set", "permissions.calendars.people.add", "ask"])
      const declined = sharingGoogle([])
      const typed = add.filter((word) => word !== "--json")
      expect((await gcal(typed, declined, "n")).code).not.toBe(0)
      expect(declined.requests.filter(({ method }) => method === "POST")).toEqual([])
      const agreed = sharingGoogle([])
      expect((await gcal(typed, agreed, "y")).code).toBe(0)
      expect(agreed.requests.filter(({ method }) => method === "POST")).toHaveLength(1)
      expect(asked).toHaveLength(2)
    })

    it.each([
      ["by default", undefined, []],
      ["at ask, with the server's --permission deny", "ask", ["--permission", "calendars.people.add=deny"]],
    ])("refuses an agent over MCP %s, before Google is asked", async (_when, level, flags) => {
      const { gcal, env, keyring } = harness(["openid", "email", ...SHARING])
      if (level) await gcal(["personal", "config", "set", "permissions.calendars.people.add", level])
      const fake = sharingGoogle([])
      const { client } = await mcpClient({ env, keyring, fetch: fake.fetch }, flags)
      try {
        const refused = (await client.callTool({
          name: "gcal_write",
          arguments: { command: "calendars people add", arguments: { calendar: "primary", email: "anna@example.com" } },
        })) as { isError?: boolean; content: { text: string }[] }
        expect(refused.isError).toBe(true)
        expect(refused.content[0]?.text).toContain("permission_error")
        expect(fake.fetch).not.toHaveBeenCalled()
      } finally {
        await client.close()
      }
    })

    it("takes the calendar's number or title from calendars list, and refuses a number it does not hold", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "store-")), "wirecat.db")
      const { gcal, env } = harness(["openid", "email", ...SHARING], { MESSAGING_STORE: store })
      rememberAccount(IDENTITY, "personal", "owner@example.com", env)
      const team = { id: "team@group.calendar.google.com", summary: "Team", accessRole: "owner", timeZone: "UTC" }
      const fake = google((url) =>
        url.pathname.endsWith("/users/me/calendarList") ? json({ items: [team] }) : json(acl()),
      )
      const unsynced = "other@group.calendar.google.com"
      expect((await gcal(["personal", "calendars", "people", "list", unsynced, "--json"], fake)).code).toBe(0)
      expect(fake.requests.at(-1)?.url.pathname).toContain(`/calendars/${encodeURIComponent(unsynced)}/acl`)
      const listed = answerOf((await gcal(["personal", "calendars", "list", "--json"], fake)).out).items
      const number = listed.find((one: { external_id: string }) => one.external_id === team.id).id
      for (const reference of [number, "team"]) {
        expect((await gcal(["personal", "calendars", "people", "list", reference, "--json"], fake)).code).toBe(0)
        expect(fake.requests.at(-1)?.url.pathname).toContain(`/calendars/${encodeURIComponent(team.id)}/acl`)
      }
      const missing = failure((await gcal(["personal", "calendars", "people", "list", "999", "--json"], fake)).err)
      expect(missing.code).toBe("not_found")
    })

    it("lists who can see a calendar, filtered by role", async () => {
      const { gcal } = harness(["openid", "email", ...SHARING])
      const fake = sharingGoogle([rule("me@example.com", "owner"), rule("anna@example.com", "freeBusyReader")])
      const listed = await gcal(
        ["personal", "calendars", "people", "list", "primary", "role:freeBusyReader", "--json"],
        fake,
      )
      expect(answerOf(listed.out).items).toEqual([{ type: "user", who: "anna@example.com", role: "freeBusyReader" }])
    })

    it("names the sign-in that adds sharing when the profile lacks it, and refuses a bad address", async () => {
      const { gcal } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
      const fake = sharingGoogle([])
      const missing = failure((await gcal(["personal", "calendars", "people", "list", "primary", "--json"], fake)).err)
      expect(missing.reason).toBe("oauth.scope-missing")
      expect(missing.message).toContain("gcal personal session start")
      await allow(gcal, "add")
      const bad = failure(
        (
          await gcal(
            add.map((word) => (word === "anna@example.com" ? "anna" : word)),
            fake,
          )
        ).err,
      )
      expect(bad.reason).toBe("sharing.bad-email")
      expect(fake.fetch).not.toHaveBeenCalled()
    })

    it("keeps no retired key among the keys a command checks", () => {
      const known = knownPermissionKeys(createProgram(), permissions)
      expect(Object.keys(RETIRED_PERMISSION_KEYS).filter((key) => known.has(key))).toEqual([])
    })
  })

  describe("a sharing key saved from 0.46.0's docs", () => {
    const saved = (env: NodeJS.ProcessEnv, config: unknown) =>
      writeFileSync(join(env.WCGCAL_CONFIG_DIR ?? "", "config.json"), JSON.stringify(config))
    const list = ["personal", "api", "calendar-events-list", "--calendar-id", "primary", "--json"]

    it.each([["api.calendar.acl"], ["api.calendar.acl.insert"], ["sharing.notify"]])(
      "%s is ignored with a warning that names the unset",
      async (key) => {
        const { gcal, env } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
        saved(env, { profiles: { personal: { permissions: { [key]: "deny" } } } })
        const fake = google()
        const listed = await gcal(list, fake)
        expect(listed.code).toBe(0)
        expect(fake.fetch).toHaveBeenCalled()
        expect(listed.err).toContain(`permissions.${key} is ignored`)
        expect(listed.err).toContain(`gcal personal config unset permissions.${key}`)
      },
    )

    it("is ignored under defaults too, and the warning names --defaults", async () => {
      const { gcal, env } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
      saved(env, { defaults: { permissions: { "sharing.notify": "deny" } } })
      const listed = await gcal(list, google())
      expect(listed.code).toBe(0)
      expect(listed.err).toContain("gcal config unset --defaults permissions.sharing.notify")
    })

    it("still refuses a typo and a new config set of a sharing key", async () => {
      const { gcal, env } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
      saved(env, { profiles: { personal: { permissions: { "sharing.notfy": "deny" } } } })
      const fake = google()
      expect((await gcal(list, fake)).code).not.toBe(0)
      expect(fake.fetch).not.toHaveBeenCalled()
      saved(env, {})
      expect((await gcal(["personal", "config", "set", "permissions.sharing.notify", "deny"])).code).not.toBe(0)
    })

    it("goes away after the unset the warning names", async () => {
      const { gcal, env } = harness(["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE])
      saved(env, { profiles: { personal: { permissions: { "sharing.notify": "deny" } } } })
      const unset = await gcal(["personal", "config", "unset", "permissions.sharing.notify"])
      expect(unset.code).toBe(0)
      expect(unset.err).not.toContain("is ignored")
      expect((await gcal(list, google())).err).not.toContain("is ignored")
    })
  })

  it("takes config set permissions.api deny, and then refuses api call and every generated method", async () => {
    const { gcal } = harness()
    const fake = google()
    expect((await gcal(["personal", "config", "set", "permissions.api", "deny", "--json"])).code).toBe(0)
    const called = await gcal(["personal", "api", "call", "calendar.events.list", "--json"], fake)
    expect(failure(called.err)).toMatchObject({
      code: "permission_error",
      details: { permission: "api.calendar.events.list" },
    })
    const generated = await gcal(["personal", "api", "calendar-colors-get", "--json"], fake)
    expect(failure(generated.err).code).toBe("permission_error")
    expect((await gcal(["api", "list", "--json"], fake)).code).toBe(0)
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("reads but never writes under permissions.api readonly", async () => {
    const { gcal } = harness()
    const fake = google()
    expect((await gcal(["personal", "config", "set", "permissions.api", "readonly"])).code).toBe(0)
    const read = ["personal", "api", "call", "calendar.events.list", "--params", '{"calendarId":"primary"}', "--json"]
    expect((await gcal(read, fake)).code).toBe(0)
    expect((await gcal(["personal", "api", "calendar-colors-get", "--json"], fake)).code).toBe(0)
    const insert = ["personal", "api", "call", "calendar.events.insert", "--params", '{"calendarId":"primary"}']
    expect(failure((await gcal([...insert, "--body", "{}", "--yes", "--json"], fake)).err)).toMatchObject({
      code: "permission_error",
      details: { permission: "api.calendar.events.insert" },
    })
    const generated = ["personal", "api", "calendar-events-delete", "--calendar-id", "primary", "--event-id", "e1"]
    expect(failure((await gcal([...generated, "--yes", "--json"], fake)).err).code).toBe("permission_error")
    expect(toCalendar(fake.requests)).toHaveLength(2)
  })

  it("refuses a permission key that names no method", async () => {
    const { gcal } = harness()
    for (const key of ["permissions.api.calendar.events.nope", "permissions.apis"]) {
      const refused = await gcal(["personal", "config", "set", key, "deny", "--json"])
      expect(failure(refused.err).code).toBe("validation_error")
    }
  })

  it("refuses every write for want of the write scope, and names session start for the owner", async () => {
    const { gcal } = harness()
    const fake = google()
    const deleted = await gcal(
      [
        ...["personal", "api", "calendar-events-delete", "--calendar-id", "primary", "--event-id", "evtfixture1"],
        ...["--yes", "--json"],
      ],
      fake,
    )
    expect(failure(deleted.err)).toMatchObject({ code: "permission_error", reason: "oauth.scope-missing" })
    expect(failure(deleted.err).message).toContain(
      "leave every box ticked on Google's page; the owner runs the fix (a terminal, or WireCat Desktop); an agent " +
        "shows this line and does not run it; to fix: gcal personal session start",
    )
    const called = await gcal(
      [
        ...["personal", "api", "call", "calendar.events.quickAdd", "--params"],
        ...['{"calendarId":"primary","text":"Example lunch"}', "--yes", "--json"],
      ],
      fake,
    )
    expect(failure(called.err).reason).toBe("oauth.scope-missing")
    expect(toCalendar(fake.requests)).toEqual([])
  })

  it("refuses a write under WCGCAL_READ_ONLY and still reads", async () => {
    const { gcal } = harness(undefined, { WCGCAL_READ_ONLY: "1" })
    const fake = google()
    const refused = await gcal(
      ["personal", "api", "calendar-events-delete", "--calendar-id", "primary", "--event-id", "evtfixture1", "--json"],
      fake,
    )
    expect(refused.code).toBe(5)
    expect(failure(refused.err).message).toContain("read-only (WCGCAL_READ_ONLY)")
    expect((await gcal(["personal", "api", "calendar-colors-get", "--json"], fake)).code).toBe(0)
    const read = ["personal", "api", "call", "calendar.events.list", "--params", '{"calendarId":"primary"}', "--json"]
    expect((await gcal(read, fake)).code).toBe(0)
    expect((await gcal(["personal", "api", "call", "calendar.colors.get", "--json"], fake)).code).toBe(0)
  })

  it.each([
    ["before the profile", ["--read-only", "personal"]],
    ["after the profile", ["personal", "--read-only"]],
  ])("refuses a write under --read-only %s and still reads", async (_where, head) => {
    const { gcal } = harness()
    const fake = google()
    const quickAdd = ["api", "call", "calendar.events.quickAdd", "--params", '{"calendarId":"primary","text":"Lunch"}']
    const refused = await gcal([...head, ...quickAdd, "--yes", "--json"], fake)
    expect(refused.code).toBe(5)
    expect(failure(refused.err).message).toContain("read-only (WCGCAL_READ_ONLY)")
    expect((await gcal([...head, "api", "calendar-colors-get", "--json"], fake)).code).toBe(0)
    expect(toCalendar(fake.requests).map(({ url }) => url.pathname)).toEqual(["/calendar/v3/colors"])
  })

  it("mcp serve --read-only refuses a write tool and still reads", async () => {
    const { env, keyring } = harness()
    const fake = google()
    const { client, close } = await mcpClient({ env, keyring, fetch: fake.fetch }, ["--read-only"])
    try {
      const tool = async (name: string, command: string, args: Record<string, unknown>) =>
        (await client.callTool({ name, arguments: { command, arguments: args } })) as {
          isError?: boolean
          content: { text: string }[]
        }
      const deleted = await tool("gcal_write", "api calendar-events-delete", { calendar_id: "primary", event_id: "e1" })
      expect(deleted.isError).toBe(true)
      expect(JSON.parse(deleted.content[0]?.text ?? "").error.message).toContain("this process is read-only")
      expect((await tool("gcal_read", "api calendar-colors-get", {})).isError).toBeFalsy()
      expect(toCalendar(fake.requests).map(({ url }) => url.pathname)).toEqual(["/calendar/v3/colors"])
    } finally {
      expect(await close()).toBe(0)
    }
  })

  it("previews a write with --dry-run and sends nothing", async () => {
    const { gcal } = harness()
    const fake = google()
    const previewed = await gcal(
      [
        ...["--dry-run", "personal", "api", "calendar-events-delete"],
        ...["--calendar-id", "primary", "--event-id", "evtfixture1", "--json"],
      ],
      fake,
    )
    expect(previewed.code).toBe(0)
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("calls a write whose outcome Google never confirmed unknown, never safe to retry", async () => {
    const api = (fetch: typeof globalThis.fetch) =>
      googleApi({
        fetch,
        scopes: () => ["https://www.googleapis.com/auth/calendar"],
        accessToken: async () => ACCESS,
      })
    const params = { calendarId: "primary", eventId: "evtfixture1" }
    const lost = api(async () => {
      throw new TypeError("fetch failed")
    })
    const unanswered = api(async () => json({}, 502))
    for (const attempt of [lost, unanswered]) {
      const error = await attempt.call("calendar.events.delete", params).catch((caught: unknown) => caught)
      expect(isCliError(error) && error.code).toBe("outcome_unknown")
      expect(isCliError(error) && error.details.retryable).toBe(false)
    }
  })

  it("calls a write a cancel cut outcome_unknown, sent once, and a cut read cancelled", async () => {
    const params = { calendarId: "primary", eventId: "evtfixture1" }
    const codeOf = async (method: string, reply: (stop: AbortController) => Promise<Response>) => {
      const stop = new AbortController()
      let sent = 0
      const api = googleApi({
        fetch: async () => {
          sent++
          return reply(stop)
        },
        scopes: () => ["https://www.googleapis.com/auth/calendar"],
        accessToken: async () => ACCESS,
        signal: stop.signal,
      })
      const error = await api.call(method, params).catch((caught: unknown) => caught)
      return { code: isCliError(error) && error.code, sent }
    }
    const cutInFlight = async (stop: AbortController) => {
      stop.abort()
      throw new DOMException("aborted", "AbortError")
    }
    const cutWhileReading = async (stop: AbortController) => {
      const body = new ReadableStream({ pull: () => stop.abort() })
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } })
    }

    expect(await codeOf("calendar.events.delete", cutInFlight)).toEqual({ code: "outcome_unknown", sent: 1 })
    expect(await codeOf("calendar.events.patch", cutWhileReading)).toEqual({ code: "outcome_unknown", sent: 1 })
    expect(await codeOf("calendar.events.get", cutInFlight)).toEqual({ code: "cancelled", sent: 1 })
  })
})

// Shapes from the Calendar API reference (Event.conferenceData, ConferenceData.entryPoints[]); every value is made up.
const CONFERENCE = {
  conferenceSolution: { key: { type: "addOn" }, name: "Example Meetings" },
  conferenceId: "fixture-conference-1",
  entryPoints: [
    {
      entryPointType: "video",
      uri: "https://meet.example.com/j/123456789?pwd=fixturepwd71#success",
      label: "meet.example.com/j/123456789",
      meetingCode: "123456789",
      passcode: "fixturepass55",
    },
    {
      entryPointType: "phone",
      uri: "tel:+12345678900,,,123456789;fixturepin33",
      label: "+1 234-567-8900",
      pin: "fixturepin33",
      regionCode: "US",
    },
    { entryPointType: "sip", uri: "sip:123456789@sip.example.com;passcode=fixturesip22", password: "fixturepw11" },
    { entryPointType: "more", uri: "https://meet.example.com/more?code=fixturemore44", accessCode: "fixtureaccess66" },
  ],
}
const SECRETS = ["fixturepwd71", "fixturepass55", "fixturepin33", "fixturesip22", "fixturepw11", "fixtureaccess66"]
const MEETING = {
  kind: "calendar#event",
  id: "evtconference1",
  status: "confirmed",
  summary: "Example review",
  start: { dateTime: "2026-11-02T10:00:00Z" },
  end: { dateTime: "2026-11-02T11:00:00Z" },
  conferenceData: CONFERENCE,
}

describe("conference secrets", () => {
  it.each([
    [["api", "calendar-events-list", "--calendar-id", "primary"], { kind: "calendar#events", items: [MEETING] }],
    [
      ["api", "calendar-events-instances", "--calendar-id", "primary", "--event-id", "evtseries1"],
      { kind: "calendar#events", items: [MEETING] },
    ],
    [
      ["api", "call", "calendar.events.get", "--params", '{"calendarId":"primary","eventId":"evtconference1"}'],
      MEETING,
    ],
  ])("never leave Google through %j", async (words, answer) => {
    const { gcal } = harness()
    const shown = await gcal(
      ["personal", ...words, "--json"],
      google(() => json(answer)),
    )
    expect(shown.code).toBe(0)
    for (const secret of SECRETS) expect(shown.out).not.toContain(secret)
    const item = answerOf(shown.out).item
    const points = (item.items?.[0] ?? item).conference_data.entry_points
    expect(points.map((point: { uri: string }) => point.uri)).toEqual([
      "https://meet.example.com/j/123456789",
      "tel:+12345678900",
      "sip:123456789@sip.example.com",
      "https://meet.example.com/more",
    ])
    expect(points[0]).toMatchObject({ label: "meet.example.com/j/123456789", meeting_code: "123456789" })
    expect(points[1]).toMatchObject({ region_code: "US" })
  })

  it("api show says an event's answer loses them; a calendar's answer has none to lose", async () => {
    const { gcal } = harness()
    expect(answerOf((await gcal(["api", "show", "calendar.events.get", "--json"])).out).item.answer).toContain(
      "passcode",
    )
    expect(answerOf((await gcal(["api", "show", "calendar.calendars.get", "--json"])).out).item.answer).toBeUndefined()
  })
})

describe("over MCP", () => {
  const serve = async (options: { readOnly?: boolean; permission?: string } = {}) => {
    const { client } = await mcpClient(
      options.readOnly ? { env: { ...process.env, WCGCAL_READ_ONLY: "1" } } : {},
      options.permission ? ["--permission", options.permission] : [],
    )
    const search = async (query: string) =>
      (
        (await client.callTool({ name: "gcal_tools_search", arguments: { query } })).structuredContent as {
          items: { command: string }[]
        }
      ).items
    return { client, search }
  }

  it("offers reads, generated writes and giving a calendar away, but not sharing, api call or clearing", async () => {
    const { client, search } = await serve()
    try {
      const commands = async (query: string) => (await search(query)).map((item) => item.command)
      expect(await commands("returns events on the specified calendar")).toContain("api calendar-events-list")
      expect(await commands("api calendar-events-delete")).toContain("api calendar-events-delete")
      expect(await commands("access control rule")).not.toContainEqual(expect.stringMatching(/^api calendar-acl-/))
      expect(await commands("transfers a secondary calendar")).toContain("api calendar-calendars-transfer-ownership")
      const offered = [
        ...(await commands("clears a primary calendar")),
        ...(await commands("call one Google Calendar API method by name")),
      ]
      for (const command of offered) expect(command).not.toMatch(/^api (call|calendar-calendars-clear)/)
      const refused = await client.callTool({
        name: "gcal_write",
        arguments: { command: "api calendar-calendars-clear", arguments: { calendar_id: "primary" } },
      })
      expect(refused.isError).toBe(true)
    } finally {
      await client.close()
    }
  })

  it("lists an event write as unavailable to an agent when the profile denies api", async () => {
    const { client, search } = await serve({ permission: "api=deny" })
    try {
      const insert = (await search("api calendar-events-insert")).find(
        (item) => item.command === "api calendar-events-insert",
      )
      expect(insert).toMatchObject({ availability: { available: false } })
      const refused = await client.callTool({
        name: "gcal_write",
        arguments: { command: "api calendar-events-insert", arguments: { calendar_id: "primary", body: "{}" } },
      })
      expect(refused.isError).toBe(true)
    } finally {
      await client.close()
    }
  })

  it("lists a write as unavailable under the read-only lock, and a denied read as unavailable", async () => {
    const locked = await serve({ readOnly: true })
    const denied = await serve({ permission: "api.calendar.events.list=deny" })
    try {
      const of = (items: { command: string }[], command: string) => items.find((item) => item.command === command)
      expect(of(await locked.search("api calendar-events-delete"), "api calendar-events-delete")).toMatchObject({
        availability: { available: false },
      })
      const allowed = of(await locked.search("returns events on the specified calendar"), "api calendar-events-list")
      expect(allowed).toBeDefined()
      expect(allowed).not.toHaveProperty("availability")
      expect(
        of(await denied.search("returns events on the specified calendar"), "api calendar-events-list"),
      ).toMatchObject({
        availability: { available: false, permission: "api.calendar.events.list" },
      })
    } finally {
      await locked.client.close()
      await denied.client.close()
    }
  })
})

describe("secrets", () => {
  it("keeps the token out of the output, the errors and the run records", async () => {
    const { gcal } = harness()
    const results = [
      await gcal(["--record", "personal", "api", "calendar-events-list", "--calendar-id", HOLIDAYS, "--json"]),
      await gcal(
        ["--record", "personal", "api", "calendar-events-list", "--calendar-id", "primary", "--json"],
        google(() => json({ error: { errors: [{ reason: "authError" }] } }, 401)),
      ),
      await gcal(
        ["--record", "personal", "api", "calendar-colors-get", "--json"],
        google(() => {
          throw new TypeError(`fetch failed for Bearer ${ACCESS}`)
        }),
      ),
      await gcal(["--record", "personal", "runs", "list", "--limit", "20", "--json"]),
    ]
    const printed = results.map(({ out, err }) => out + err).join("\n")
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
      )
    const onDisk = files(tmpdir())
      .filter((path) => statSync(path).size < 50_000_000)
      .map((path) => readFileSync(path).toString("latin1"))
      .join("\n")
    expect(onDisk).toContain("/calendar/v3/calendars/{calendarId}/events")
    for (const marker of MARKERS) {
      expect(printed).not.toContain(marker)
      expect(onDisk).not.toContain(marker)
    }
    expect(onDisk).not.toContain(encodeURIComponent(HOLIDAYS))
  })

  it("refreshes an expired sign-in and keeps both tokens out of the output and the run records", async () => {
    const { gcal } = harness(undefined, undefined, Date.now() - 60_000)
    const fake = google((url) =>
      url.href === "https://oauth2.googleapis.com/token"
        ? json({ access_token: REFRESHED, expires_in: 3600, scope: CALENDAR_READ_SCOPE, token_type: "Bearer" })
        : json(EVENTS),
    )
    const listed = await gcal(
      ["--record", "personal", "api", "calendar-events-list", "--calendar-id", "primary", "--json"],
      fake,
    )
    expect(listed.code).toBe(0)
    expect(toCalendar(fake.requests)[0]?.authorization).toBe(`Bearer ${REFRESHED}`)
    const runs = await gcal(["--record", "personal", "runs", "list", "--limit", "5", "--json"])
    for (const marker of MARKERS) expect(listed.out + listed.err + runs.out + runs.err).not.toContain(marker)
  })
})

// Shapes from the Calendar API reference (Events resource, Recurring events guide); every value is made up.
const SERIES = {
  kind: "calendar#event",
  id: "evtseries1",
  status: "confirmed",
  summary: "Example weekly",
  start: { dateTime: "2026-11-02T10:00:00Z" },
  end: { dateTime: "2026-11-02T11:00:00Z" },
  recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20270701T170000Z"],
}
const SINGLE = { ...SERIES, id: "evtsingle1", summary: "Example one-off", recurrence: undefined }

describe("the calendar keys hold on api writes", () => {
  const WRITER = ["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE]
  const writes = (event: unknown = SINGLE) =>
    google((_url, init) => ((init?.method ?? "GET") === "DELETE" ? new Response(null, { status: 204 }) : json(event)))
  const insert = ["personal", "api", "calendar-events-insert", "--calendar-id", "primary", "--body", "{}"]
  const remove = ["personal", "api", "calendar-events-delete", "--calendar-id", "primary", "--event-id", "evtseries1"]
  const methods = (fake: ReturnType<typeof google>) => toCalendar(fake.requests).map(({ method }) => method)

  it.each([
    [[...insert, "--send-updates", "all"]],
    [[...insert, "--send-updates", "externalOnly"]],
    [[...insert, "--send-notifications", "true"]],
    [
      [
        ...["personal", "api", "call", "calendar.events.delete", "--params"],
        '{"calendarId":"primary","eventId":"evtsingle1","sendUpdates":"all"}',
      ],
    ],
    [
      [
        ...["personal", "api", "call", "calendar.events.quickAdd", "--params"],
        '{"calendarId":"primary","text":"Example lunch","sendNotifications":true}',
      ],
    ],
  ])("refuses mailing attendees through %j while events.notify is deny", async (words) => {
    const { gcal } = harness(WRITER)
    const fake = writes()
    const refused = failure((await gcal([...words, "--yes", "--json"], fake)).err)
    expect(refused).toMatchObject({ code: "permission_error", details: { permission: "events.notify" } })
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("asks one question naming both keys once events.notify is ask, and mails once it is allow", async () => {
    const { gcal, asked } = harness(WRITER)
    const fake = writes()
    expect((await gcal(["personal", "config", "set", "permissions.events.notify", "ask"])).code).toBe(0)
    expect((await gcal([...insert, "--send-updates", "all"], fake, "y")).code).toBe(0)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain("events.notify")
    expect(asked[0]).not.toContain("api.calendar.events.insert")
    expect((await gcal(["personal", "config", "set", "permissions.events.notify", "allow"])).code).toBe(0)
    expect((await gcal([...insert, "--send-updates", "all", "--yes", "--json"], fake)).code).toBe(0)
    expect(toCalendar(fake.requests).map(({ url }) => url.searchParams.get("sendUpdates"))).toEqual(["all", "all"])
  })

  it("sends with sendUpdates=none under the default levels", async () => {
    const { gcal } = harness(WRITER)
    const fake = writes()
    expect((await gcal([...insert, "--send-updates", "none", "--yes", "--json"], fake)).code).toBe(0)
    expect(methods(fake)).toEqual(["POST"])
  })

  it.each([
    [remove],
    [
      [
        ...["personal", "api", "calendar-events-patch", "--calendar-id", "primary", "--event-id", "evtseries1"],
        ...["--body", '{"status":"cancelled"}'],
      ],
    ],
  ])("refuses removing a whole series through %j: Google is only read", async (words) => {
    const { gcal } = harness(WRITER)
    const fake = writes(SERIES)
    const refused = failure((await gcal([...words, "--yes", "--json"], fake)).err)
    expect(refused).toMatchObject({ code: "permission_error", details: { permission: "events.delete.series" } })
    expect(methods(fake)).toEqual(["GET"])
    expect(toCalendar(fake.requests)[0]?.url.pathname).toBe("/calendar/v3/calendars/primary/events/evtseries1")
  })

  it("deletes a single event after the look, and a series without one once events.delete.series is allow", async () => {
    const { gcal } = harness(WRITER)
    const single = writes(SINGLE)
    expect((await gcal([...remove, "--yes", "--json"], single)).code).toBe(0)
    expect(methods(single)).toEqual(["GET", "DELETE"])
    expect((await gcal(["personal", "config", "set", "permissions.events.delete.series", "allow"])).code).toBe(0)
    const series = writes(SERIES)
    expect((await gcal([...remove, "--yes", "--json"], series)).code).toBe(0)
    expect(methods(series)).toEqual(["DELETE"])
  })

  it("names the missing write sign-in before looking at the event", async () => {
    const { gcal } = harness()
    const fake = writes(SERIES)
    expect(failure((await gcal([...remove, "--yes", "--json"], fake)).err).reason).toBe("oauth.scope-missing")
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("previews every key and its level with --dry-run, api call included, and sends nothing", async () => {
    const { gcal } = harness(WRITER)
    const fake = writes()
    const called = await gcal(
      [
        ...["--dry-run", "personal", "api", "call", "calendar.events.delete", "--params"],
        ...['{"calendarId":"primary","eventId":"evtseries1"}', "--json"],
      ],
      fake,
    )
    expect(answerOf(called.out).item.permissions).toEqual([
      { key: "api.calendar.events.delete", level: "ask" },
      { key: "events.delete", level: "ask" },
      { key: "events.delete.series", level: "deny", when: "the event repeats" },
    ])
    expect(answerOf(called.out).item.permission).toEqual({ key: "api.calendar.events.delete", level: "ask" })
    expect(failure((await gcal(["--dry-run", ...insert, "--send-updates", "all", "--json"], fake)).err)).toMatchObject({
      code: "permission_error",
      details: { permission: "events.notify" },
    })
    expect((await gcal(["personal", "config", "set", "permissions.events.notify", "ask"])).code).toBe(0)
    const mailing = await gcal([...insert, "--send-updates", "all", "--dry-run", "--json"], fake)
    expect(answerOf(mailing.out).item.permissions).toEqual([
      { key: "api.calendar.events.insert", level: "allow" },
      { key: "events.create", level: "allow" },
      { key: "events.notify", level: "ask" },
    ])
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("holds over MCP: an agent cannot mail attendees or delete a series", async () => {
    const { env, keyring } = harness(WRITER)
    const fake = writes(SERIES)
    const { client } = await mcpClient({ env, keyring, fetch: fake.fetch })
    try {
      const write = async (command: string, args: Record<string, unknown>) =>
        (await client.callTool({ name: "gcal_write", arguments: { command, arguments: args } })) as {
          isError?: boolean
          content: { text: string }[]
        }
      const mailed = await write("api calendar-events-insert", {
        calendar_id: "primary",
        send_updates: "all",
        body: "{}",
      })
      expect(mailed.isError).toBe(true)
      expect(mailed.content[0]?.text).toContain("events.notify")
      expect(fake.fetch).not.toHaveBeenCalled()
      const deleted = await write("api calendar-events-delete", { calendar_id: "primary", event_id: "evtseries1" })
      expect(deleted.isError).toBe(true)
      expect(deleted.content[0]?.text).toContain("events.delete.series")
      expect(methods(fake)).toEqual(["GET"])
    } finally {
      await client.close()
    }
  })
})

describe("the events command keys hold on api calls", () => {
  const WRITER = ["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE]
  const event = { calendarId: "primary", eventId: "evtsingle1" }
  const called = (method: string, params: Record<string, unknown>, body?: Record<string, unknown>) => [
    ...["personal", "api", "call", method, "--params", JSON.stringify(params)],
    ...(body ? ["--body", JSON.stringify(body)] : []),
  ]
  const CASES: [string, string[]][] = [
    ["events.list", called("calendar.events.list", { calendarId: "primary" })],
    ["events.list", called("calendar.events.instances", event)],
    ["events.show", called("calendar.events.get", event)],
    ["events.create", called("calendar.events.insert", { calendarId: "primary" }, {})],
    ["events.create", called("calendar.events.quickAdd", { calendarId: "primary", text: "Example lunch" })],
    ["events.import", called("calendar.events.import", { calendarId: "primary" }, { iCalUID: "uid@example.com" })],
    ["events.update", called("calendar.events.patch", event, {})],
    ["events.update", called("calendar.events.update", event, {})],
    ["events.delete", called("calendar.events.patch", event, { status: "cancelled" })],
    ["events.delete", called("calendar.events.delete", event)],
    ["events.move", called("calendar.events.move", { ...event, destination: "team" })],
    ["events.list", ["personal", "api", "calendar-events-list", "--calendar-id", "primary"]],
    ["events.delete", ["personal", "api", "calendar-events-delete", "--calendar-id", "primary", "--event-id", "e1"]],
  ]

  it.each(CASES)("while %s is deny, refuses %j and sends nothing", async (key, words) => {
    const { gcal } = harness(WRITER)
    const fake = google(() => json(SINGLE))
    expect((await gcal(["personal", "config", "set", `permissions.${key}`, "deny"])).code).toBe(0)
    const refused = failure((await gcal([...words, "--yes", "--json"], fake)).err)
    expect(refused).toMatchObject({ code: "permission_error", details: { permission: key } })
    const preview = failure((await gcal(["--dry-run", ...words, "--json"], fake)).err)
    expect(preview).toMatchObject({ code: "permission_error", details: { permission: key } })
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("previews the command key with its level, and api show names it", async () => {
    const { gcal } = harness(WRITER)
    const fake = google()
    const previewed = await gcal(["--dry-run", ...called("calendar.events.patch", event, { status: "cancelled" })])
    expect(answerOf(previewed.out).item.permissions).toEqual([
      { key: "api.calendar.events.patch", level: "allow" },
      { key: "events.update", level: "allow" },
      { key: "events.delete", level: "ask" },
      { key: "events.delete.series", level: "deny", when: "the event repeats" },
    ])
    const shown = answerOf((await gcal(["api", "show", "calendar.events.patch", "--json"])).out).item
    expect(shown.permission).toBe("api.calendar.events.patch")
    expect(shown.also_checks).toEqual([
      "events.update",
      { key: "events.delete", when: "the body sets status cancelled" },
    ])
    const listed = answerOf((await gcal(["api", "show", "calendar.events.list", "--json"])).out).item
    expect(listed.also_checks).toEqual(["events.list"])
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("asks before an import, as events import does", async () => {
    const { gcal } = harness(WRITER)
    const fake = google(() => json(SINGLE))
    const words = called("calendar.events.import", { calendarId: "primary" }, { iCalUID: "uid@example.com" })
    expect(failure((await gcal([...words, "--json"], fake)).err)).toMatchObject({
      code: "confirmation_required",
      details: { permission: "events.import" },
    })
    expect(fake.fetch).not.toHaveBeenCalled()
  })

  it("holds over MCP under mcp serve --permission", async () => {
    const { env, keyring } = harness(WRITER)
    const fake = google(() => json(SINGLE))
    const { client } = await mcpClient({ env, keyring, fetch: fake.fetch }, [
      ...["--permission", "events.delete=deny", "--permission", "events.list=deny"],
    ])
    try {
      const tool = async (name: string, command: string, args: Record<string, unknown>) =>
        (await client.callTool({ name, arguments: { command, arguments: args } })) as {
          isError?: boolean
          content: { text: string }[]
        }
      const deleted = await tool("gcal_write", "api calendar-events-delete", { calendar_id: "primary", event_id: "e1" })
      // cli-core refuses a denied alsoChecks key before gcal's own guard runs, and adds `sent: false` to the details.
      const refusedFor = (key: string) => ({
        code: "permission_error",
        reason: "permission.level",
        details: expect.objectContaining({ permission: key }),
        message: expect.stringMatching(
          new RegExp(`denies ${key.replace(".", "\\.")} .*config set permissions\\.${key.replace(".", "\\.")} allow`),
        ),
      })
      expect(deleted.isError).toBe(true)
      expect(JSON.parse(deleted.content[0]?.text ?? "").error).toMatchObject(refusedFor("events.delete"))
      const listed = await tool("gcal_read", "api calendar-events-list", { calendar_id: "primary" })
      expect(listed.isError).toBe(true)
      expect(JSON.parse(listed.content[0]?.text ?? "").error).toMatchObject(refusedFor("events.list"))
      expect(fake.fetch).not.toHaveBeenCalled()
    } finally {
      await client.close()
    }
  })
})

// Shapes from the Calendar API reference (Events resource: description, location); every value is made up.
const SECRET_TEXT = {
  ...MEETING,
  id: "evttext1",
  description:
    'Agenda<br>Join: <a href="https://meet.example.com/j/123?pwd=fixturelink92">meeting</a><br>Passcode: fixturedesc81',
  location: "https://meet.example.com/j/123?pwd=fixtureloc73",
  attendees: [{ email: "ana@example.com", displayName: "Ana Example", responseStatus: "needsAction" }],
}
const TEXT_SECRETS = ["fixturelink92", "fixturedesc81", "fixtureloc73"]

describe("event text", () => {
  it.each([
    [["api", "calendar-events-list", "--calendar-id", "primary"], { kind: "calendar#events", items: [SECRET_TEXT] }],
    [
      ["api", "calendar-events-instances", "--calendar-id", "primary", "--event-id", "evtseries1"],
      { kind: "calendar#events", items: [SECRET_TEXT] },
    ],
    [["api", "calendar-events-get", "--calendar-id", "primary", "--event-id", "evttext1"], SECRET_TEXT],
    [
      ["api", "calendar-events-insert", "--calendar-id", "primary", "--body", "{}", "--yes"],
      SECRET_TEXT,
      ["openid", "email", CALENDAR_READ_SCOPE, EVENTS_SCOPE],
    ],
  ])("loses passcodes and link queries, and is marked untrusted, through %j", async (words, answer, scopes?) => {
    const { gcal } = harness(scopes)
    const shown = await gcal(
      ["personal", ...words, "--json"],
      google(() => json(answer)),
    )
    expect(shown.code).toBe(0)
    for (const secret of [...TEXT_SECRETS, ...SECRETS]) expect(shown.out).not.toContain(secret)
    const item = answerOf(shown.out).item
    const event = item.items?.[0] ?? item
    expect(event.description).toBe("Agenda\nJoin: https://meet.example.com/j/123 meeting")
    expect(event.location).toBe("https://meet.example.com/j/123")
    const prefix = item.items ? "items." : ""
    expect(item.untrusted).toEqual(
      expect.arrayContaining(
        ["summary", "description", "location", "attendees.display_name"].map((path) => prefix + path),
      ),
    )
  })

  it("leaves a calendar's answer unmarked", async () => {
    const { gcal } = harness()
    const calendar = { kind: "calendar#calendar", id: "primary", summary: "Example", description: "Passcode: kept" }
    const shown = answerOf(
      (
        await gcal(
          ["personal", "api", "calendar-calendars-get", "--calendar-id", "primary", "--json"],
          google(() => json(calendar)),
        )
      ).out,
    ).item
    expect(shown.untrusted).toBeUndefined()
  })
})
