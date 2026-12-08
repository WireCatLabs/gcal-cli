import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { IDENTITY } from "./identity.js"
import { run } from "./program.js"

const ran = async (argv: string[], env?: NodeJS.ProcessEnv) => {
  const out: string[] = []
  const err: string[] = []
  const code = await run(argv, {
    streams: { data: (text) => out.push(text), diagnostic: (text) => err.push(text) },
    tty: false,
    ...(env ? { env } : {}),
  })
  return { code, out: out.join("\n"), err: err.join("\n") }
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const json = (text: string) => {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed) || !isRecord(parsed.item)) throw new Error(`not an answer with one item: ${text}`)
  return { item: parsed.item }
}

it("lists the required root commands and config", async () => {
  const { code, out } = await ran(["commands", "--json"])
  expect(code).toBe(0)
  const required = ["commands", "doctor", "guide", "skill", "mcp", "upgrade", "config", "runs"]
  expect(JSON.parse(out).commands).toEqual(
    expect.arrayContaining(required.map((name) => expect.objectContaining({ name }))),
  )
})

it("models lists the text models search uses, and a download refuses --offline", async () => {
  const listed = await ran(["models", "list", "kind:text", "--json"])
  expect(listed.code).toBe(0)
  const items: { id: string; kind: string; default: boolean }[] = JSON.parse(listed.out).items
  expect(items.map((item) => item.id)).toEqual(expect.arrayContaining(["e5-small", "embeddinggemma"]))
  expect(items.filter((item) => item.kind === "text" && item.default)).toHaveLength(1)
  const refused = await ran(["--offline", "models", "download", "e5-small", "--json"])
  expect(refused.code).not.toBe(0)
  expect(JSON.parse(refused.err.trim().split("\n").at(-1) ?? "{}").error.reason).toBe("model.offline")
})

it("doctor answers without a config file", async () => {
  const { code, out } = await ran(["doctor", "--json"])
  expect(code).toBe(0)
  expect(json(out).item).toMatchObject({ config: { found: false, issues: [] }, profiles: [], read_only: null })
})

it("doctor names the store, the OAuth app and where it comes from, and the profile lock", async () => {
  const bare = { ...process.env, WCGCAL_GOOGLE_CLIENT_ID: "", WCGCAL_GOOGLE_CLIENT_SECRET: "" }
  const report = json((await ran(["doctor", "--json"], bare)).out).item
  expect(report).toMatchObject({
    store: { path: expect.any(String), exists: expect.any(Boolean) },
    oauth_client: { client: "wirecat", source: "constants" },
    profile_lock: null,
    credential_file: { found: false },
  })
  const own = { ...bare, WCGCAL_GOOGLE_CLIENT_ID: "fixture.apps", WCGCAL_PROFILE_LOCK: "work" }
  expect(json((await ran(["doctor", "--json"], own)).out).item).toMatchObject({
    oauth_client: { client: "own", source: "env" },
    profile_lock: "work",
  })
  const secretOnly = { ...bare, WCGCAL_GOOGLE_CLIENT_SECRET: "fixture-secret" }
  expect(json((await ran(["doctor", "--json"], secretOnly)).out).item.oauth_client).toEqual({
    client: null,
    source: null,
    reason: expect.stringContaining("WCGCAL_GOOGLE_CLIENT_ID"),
  })
})

it("doctor --online says whether npm has a newer gcal, asking npm only", async () => {
  const asked: string[] = []
  const out: string[] = []
  const code = await run(["doctor", "--online", "--json"], {
    streams: { data: (text) => out.push(text), diagnostic: () => undefined },
    tty: false,
    fetch: (async (url: string) => {
      asked.push(String(url))
      return new Response(JSON.stringify({ version: "999.0.0" }), { status: 200 })
    }) as typeof fetch,
  })
  expect(code).toBe(0)
  expect(asked).toEqual(["https://registry.npmjs.org/@wirecat/gcal-cli/latest"])
  expect(JSON.stringify(json(out.join("\n")).item.online)).toContain('"newer":true')
})

const withConfig = async (text: string, check: (config: unknown) => void) => {
  const dir = process.env.WCGCAL_CONFIG_DIR ?? ""
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "config.json"), text)
  try {
    const { code, out } = await ran(["doctor", "--json"])
    expect(code).toBe(0)
    check(json(out).item.config)
  } finally {
    rmSync(join(dir, "config.json"))
  }
}

it("doctor reports invalid JSON as an issue", async () => {
  await withConfig('{\n  "defaults": {\n', (config) =>
    expect(config).toMatchObject({ found: true, issues: [{ kind: "invalid_json", line: 3 }] }),
  )
})

it("doctor reports an unknown setting with the command that removes it", async () => {
  await withConfig('{ "defaults": { "limt": 3 } }', (config) =>
    expect(config).toMatchObject({
      found: true,
      issues: [{ kind: "unknown_setting", key: "limt", fix: "gcal config unset --defaults limt" }],
    }),
  )
})

it("doctor names a saved permission key no command checks", async () => {
  await withConfig(
    '{ "profiles": { "personal": { "permissions": { "api.calendar.events.nope": "deny" } } } }',
    (config) =>
      expect(config).toMatchObject({
        issues: [
          expect.objectContaining({
            kind: "unknown_permission",
            fix: "gcal personal config unset permissions.api.calendar.events.nope",
          }),
        ],
      }),
  )
})

it("doctor reports settings an environment variable breaks, and still answers", async () => {
  const report = json((await ran(["doctor", "--json"], { ...process.env, WCGCAL_EMBEDDING_DIMS: "many" })).out).item
  expect(report).toMatchObject({ config: { issues: [] }, settings: { error: expect.any(String) }, profiles: null })
})

it.skipIf(process.platform === "win32")(
  "doctor names a config file and folder others can read, with the chmod that fixes each",
  async () => {
    const dir = process.env.WCGCAL_CONFIG_DIR ?? ""
    const file = join(dir, "config.json")
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, "{}")
    chmodSync(file, 0o644)
    chmodSync(dir, 0o775)
    try {
      const { code, out, err } = await ran(["doctor", "--json"])
      expect(code).toBe(0)
      expect(json(out).item.files).toEqual({
        checked: true,
        ok: false,
        problems: [
          { path: file, mode: "0644", want: "0600" },
          { path: dir, mode: "0775", want: "0700" },
        ],
      })
      expect(err).toContain(`to make it private: chmod 600 '${file}'`)
      expect(err).toContain(`to make it private: chmod 700 '${dir}'`)

      chmodSync(dir, 0o700)
      expect((await ran(["personal", "config", "set", "--defaults", "limit", "5"])).code).toBe(0)
      expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(json((await ran(["doctor", "--json"])).out).item.files).toEqual({ checked: true, ok: true, problems: [] })
    } finally {
      rmSync(file)
    }
  },
)

it("config show names the profile it was given", async () => {
  const { code, out } = await ran(["personal", "config", "show", "--json"])
  expect(code).toBe(0)
  expect(json(out).item).toMatchObject({ profile: "personal", profile_from: "first word" })
})

it("config migrate writes the settings the file lacks, keeps the owner's, and repeats as a no-op", async () => {
  const file = join(process.env.WCGCAL_CONFIG_DIR ?? "", "config.json")
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, JSON.stringify({ profiles: {}, defaults: { limit: 5 } }))
  try {
    const { code, out } = await ran(["config", "migrate", "--json"])
    expect(code).toBe(0)
    expect(json(out).item.added).toContain("defaults.record")
    const saved = JSON.parse(readFileSync(file, "utf8"))
    expect(Object.keys(saved)).toEqual(["profiles", "defaults"])
    expect(saved.defaults).toMatchObject({ limit: 5, record: true })
    const filled = readFileSync(file, "utf8")
    expect(json((await ran(["config", "migrate", "--json"])).out).item.added).toEqual([])
    expect(readFileSync(file, "utf8")).toBe(filled)
  } finally {
    rmSync(file)
  }
})

it("skill show prints the packaged skill", async () => {
  const { code, out } = await ran(["skill", "show"])
  expect(code).toBe(0)
  expect(out).toContain(readFileSync(new URL("../skills/gcal-cli/SKILL.md", import.meta.url), "utf8").split("\n")[0])
})

it("mcp serve without a profile stops and says so", async () => {
  const { code, err } = await ran(["mcp", "serve", "--json"])
  expect(code).toBe(2)
  expect(err).toContain("validation_error")
})

it("upgrade --check installs nothing when npm cannot be reached", async () => {
  const { code, out } = await ran(["upgrade", "--check", "--json"])
  expect(code).toBe(0)
  expect(json(out).item).toMatchObject({ current: IDENTITY.version, latest: null, updated: false })
})

it("keeps a failed command as a run, and runs list, show and path read it back", async () => {
  expect((await ran(["--no-such-flag"])).code).toBe(2)
  const listed = await ran(["runs", "list", "--limit", "5", "--page", "1", "--json"])
  expect(listed.code).toBe(0)
  const failed: unknown = JSON.parse(listed.out).items.find((run: { status: string }) => run.status === "failed")
  if (!isRecord(failed) || typeof failed.run_id !== "string") throw new Error(`no failed run in ${listed.out}`)
  const id = failed.run_id
  const shown = await ran(["runs", "show", id, "--json"])
  expect(shown.code).toBe(0)
  expect(shown.out).toContain(id)
  expect((await ran(["runs", "show", id, "--problems", "--json"])).code).toBe(0)
  const path = await ran(["runs", "path", id])
  expect(path.code).toBe(0)
  expect(path.out).toContain(id)
})

it("a failed run keeps the words typed, and record_input false masks them", async () => {
  const keptArgv = async (words: string) => {
    expect((await ran(["personal", "skill", "show", words])).code).toBe(2)
    const { out } = await ran(["runs", "list", "--limit", "50", "--json"])
    return JSON.parse(out).items.map((run: { argv: string[] }) => run.argv)
  }
  expect(await keptArgv("weekly report")).toContainEqual(["personal", "skill", "show", "weekly report"])
  expect((await ran(["personal", "config", "set", "record_input", "false"])).code).toBe(0)
  const masked = await keptArgv("monthly report")
  expect(JSON.stringify(masked)).not.toContain("monthly report")
  expect(masked).toContainEqual(["personal", "skill", "show", "[redacted]"])
  expect((await ran(["personal", "config", "unset", "record_input"])).code).toBe(0)
})
