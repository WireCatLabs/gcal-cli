import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { checkSandbox } from "./testing/check-script.js"

const check = (...args: string[]) =>
  spawnSync("bin/gcal-write-check", args, {
    encoding: "utf8",
    env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: "disabled:" },
  })

describe.skipIf(process.platform === "win32")("bin/gcal-write-check", () => {
  it("lists its steps in order on --dry-run, without building or calling Google", () => {
    const { status, stdout } = check("--dry-run", "personal", "test@group.calendar.example.com")
    expect(status).toBe(0)
    expect(
      stdout
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split(":")[0]),
    ).toEqual(["session", "calendar", "create", "update", "respond", "delete"])
  })

  it("refuses to run without both a profile and a calendar; it never picks either", () => {
    for (const args of [["--dry-run"], ["--dry-run", "personal"]]) {
      const { status, stderr } = check(...args)
      expect(status).toBe(2)
      expect(stderr).toContain("usage: bin/gcal-write-check")
    }
  })
  describe("with the store in a temp folder", () => {
    let sandbox: ReturnType<typeof checkSandbox>
    afterEach(() => sandbox.remove())

    it("runs gcal on a fresh state folder holding only that profile's file, and removes it on exit", () => {
      sandbox = checkSandbox("gcal-write-check")
      sandbox.addProfile("fake", '{"synthetic":true}')
      sandbox.addProfile("other", '{"other":true}')
      const { status, stderr } = sandbox.run("fake", "test@group.calendar.example.com")
      expect(status).toBe(1)
      expect(stderr).toContain("FAILED at step session: auth_required: fake gcal stops here")
      const seen = sandbox.seen()
      expect(seen).toMatchObject({ stateMode: "700", account: '{"synthetic":true}', accountMode: "600" })
      expect(seen.accounts).toEqual(["fake.json"])
      expect(seen.state.startsWith(join(sandbox.root, "tmp"))).toBe(true)
      expect(sandbox.leftInTemp()).toEqual([])
    })

    it("shows cli-core's notes on stderr and nothing else gcal wrote there", () => {
      sandbox = checkSandbox("gcal-write-check")
      sandbox.addProfile("fake", "{}")
      const { stderr } = sandbox.run("fake", "test@group.calendar.example.com")
      expect(stderr).toContain("gcal: a note from cli-core")
      expect(stderr).not.toContain("an event title")
    })

    it("stops before building when the profile has no file, and leaves no folder behind", () => {
      sandbox = checkSandbox("gcal-write-check")
      const { status, stderr } = sandbox.run("fake", "test@group.calendar.example.com")
      expect(status).toBe(1)
      expect(stderr).toContain("no profile named fake in ")
      expect(sandbox.built()).toBe(false)
      expect(sandbox.leftInTemp()).toEqual([])
    })
  })
})
