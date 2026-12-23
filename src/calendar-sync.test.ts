import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MessageStore } from "@wirecat/cli-core"
import { calendarSyncContract } from "@wirecat/cli-core/testing"
import { afterEach, describe, it } from "vitest"
import { openGcalStore, PROVIDER } from "./store.js"

const stores: MessageStore[] = []
afterEach(async () => {
  for (const store of stores.splice(0)) await store.close()
})

describe("calendarSyncContract over gcal's store", () => {
  for (const { name, run } of calendarSyncContract(async () => {
    const path = join(mkdtempSync(join(tmpdir(), "gcal-sync-")), "wirecat.db")
    const store = await openGcalStore({ ...process.env, MESSAGING_STORE: path })
    stores.push(store)
    const key = { provider: PROVIDER.name, account: "owner@example.com" }
    return { store: store.calendar, accountId: await store.accounts.saveAccount(key, { name: null }) }
  }))
    it(name, run)
})
