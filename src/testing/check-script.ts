import { spawnSync } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const FAKE_GCAL = `
const fs = require("node:fs")
const path = require("node:path")
const state = process.env.WCGCAL_STATE_DIR
const file = path.join(state, "accounts", process.argv[2] + ".json")
const mode = (p) => (fs.statSync(p).mode & 0o777).toString(8)
fs.writeFileSync(process.env.FAKE_GCAL_SEEN, JSON.stringify({
  state, stateMode: mode(state), account: fs.readFileSync(file, "utf8"), accountMode: mode(file),
  accounts: fs.readdirSync(path.join(state, "accounts")),
}))
console.error("gcal: a note from cli-core")
console.error("an event title that must stay hidden")
console.error(JSON.stringify({ error: { code: "auth_required", message: "fake gcal stops here" } }))
process.exit(1)
`

/**
 * A copy of a bin/ live check in a throwaway repository: a fake `gcal.js` that records the state folder it was given
 * and fails the first step, a `pnpm` that builds nothing, and a home with one synthetic profile file.
 */
export const checkSandbox = (script: string) => {
  const root = mkdtempSync(join(tmpdir(), "gcal-check-"))
  const repo = join(root, "repo")
  mkdirSync(join(repo, "bin"), { recursive: true })
  mkdirSync(join(repo, "dist", "bin"), { recursive: true })
  copyFileSync(join("bin", script), join(repo, "bin", script))
  chmodSync(join(repo, "bin", script), 0o755)
  writeFileSync(join(repo, "dist", "bin", "gcal.js"), FAKE_GCAL)
  const tools = join(root, "tools")
  mkdirSync(tools)
  writeFileSync(join(tools, "pnpm"), `#!/bin/sh\ntouch "${join(root, "built")}"\n`, { mode: 0o755 })
  const home = join(root, "home")
  const accounts = join(home, ".local", "share", "gcal-cli", "accounts")
  mkdirSync(accounts, { recursive: true })
  const temp = join(root, "tmp")
  mkdirSync(temp)
  const seen = join(root, "seen.json")
  return {
    root,
    addProfile: (name: string, content: string) => writeFileSync(join(accounts, `${name}.json`), content),
    run: (...args: string[]) =>
      spawnSync(join(repo, "bin", script), args, {
        encoding: "utf8",
        windowsHide: true,
        env: {
          PATH: `${tools}:${process.env.PATH}`,
          HOME: home,
          TMPDIR: temp,
          MESSAGING_STORE: join(temp, "store.db"),
          DBUS_SESSION_BUS_ADDRESS: "disabled:",
          FAKE_GCAL_SEEN: seen,
        },
      }),
    seen: () => JSON.parse(readFileSync(seen, "utf8")) as { state: string; accounts: string[] },
    built: () => readdirSync(root).includes("built"),
    leftInTemp: () => readdirSync(temp),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}
