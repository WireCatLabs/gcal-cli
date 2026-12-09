import type { ManifestIdentity } from "@wirecat/cli-base/wcat/manifest"
import type { AppIdentity } from "@wirecat/cli-core"
import { REASONS } from "./reasons.js"
import { VERSION } from "./version.js"

export const PACKAGE = "@wirecat/gcal-cli"

export const IDENTITY: AppIdentity = {
  command: "gcal",
  appName: "gcal-cli",
  envPrefix: "WCGCAL",
  description:
    "Google Calendar and Google Meet for the terminal, scripts and AI agents: sync, search and change events, read calls",
  version: VERSION,
  issues: "https://github.com/WireCatLabs/gcal-cli/issues/new",
  messenger: false,
  contentLanguages: ["en", "ru"],
  // One events.list page of up to 2500 events, or one series' events.instances, on an ordinary link; an estimate
  // until a live run measures it. The sync's request budget is the deadline, less its margin, divided by this.
  requestMs: 1_500,
  errors: { reasons: REASONS },
}

// What `wcat` and WireCat Desktop show before the tool is installed; src/wcat.ts adds the permission keys. `hosts` is
// also the list hostFetch holds every request to: a Google host missing here fails before anything is sent.
export const DESKTOP: ManifestIdentity & { hosts: readonly string[] } = {
  ...IDENTITY,
  docs: "https://github.com/WireCatLabs/gcal-cli#readme",
  // One port per WireCat tool, so two servers never collide (wirecat-desktop docs/dev/cli-registry.md).
  mcpPort: 8754,
  tagline: "Google Calendar events, searchable on your computer",
  syncs: "calendar events and Google Meet calls",
  signIn: {
    gives:
      "Lets your agent read your Google calendars, create, change and delete events, share a calendar's free/busy " +
      "times, and read and make Google Meet calls; read-only is an option.",
    asks:
      "Google asks you to sign in and allow reading your calendars, changing their events, sharing them and Google " +
      "Meet, or reading your calendars only.",
    methods: [
      {
        id: "browser",
        label: "Browser",
        words: ["{profile}", "session", "start", "--json"],
        clientFile: "--client-file",
        readOnly: ["--access", "read"],
        readOnlyMinVersion: "0.42.0",
      },
    ],
  },
  hosts: [
    "accounts.google.com",
    "oauth2.googleapis.com",
    "openidconnect.googleapis.com",
    "www.googleapis.com",
    "meet.googleapis.com",
  ],
  userHosts: "the calendar feed (ICS) addresses you add",
}

export const SKILL = new URL("../skills/gcal-cli/SKILL.md", import.meta.url)
