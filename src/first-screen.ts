import { fileURLToPath } from "node:url"
import { metaOf } from "@wirecat/cli-base/commands"
import { type FirstScreen, guideCommand, type HelpSection, inSection, MEMO_SCENARIOS } from "@wirecat/cli-core"
import type { Command } from "commander"
import { IDENTITY } from "./identity.js"

const SECTIONS: Record<string, HelpSection> = {
  calendars: "read",
  meetings: "read",
  store: "read",
  search: "read",
  people: "read",
  links: "organise",
  api: "read",
  sync: "automate",
  schedule: "automate",
  session: "setup",
  models: "setup",
}

export const guide = () =>
  guideCommand(IDENTITY, {
    directory: fileURLToPath(new URL("../scenarios", import.meta.url)),
    worksWith: [MEMO_SCENARIOS.personBrief],
  })

export const FIRST_SCREEN: FirstScreen = {
  pitch: "Google Calendar in a local store: search it offline, find free time, change events.",
  can: [
    { command: "calendars sync <calendar>", does: "choose calendars; only these are copied" },
    { command: "sync", does: "copy what changed since the last sync" },
    { command: 'search events "budget review"', does: "every stored event, by words and meaning, offline" },
    { command: "events list person:ana@example.com", does: "upcoming events with one person" },
    { command: "calendars busy --duration-minutes 30", does: "free stretches the calendars share this week" },
    { command: "events create <calendar> --title …", does: "add an event; attendees are mailed only if you say" },
    { command: "events prepare", does: "the next meeting's people and recent exchanges, for a brief" },
  ],
  start: `${IDENTITY.command} personal session start`,
}

/** Sections for `commands`: gcal's own groups; `events` splits, its reads apart from the commands that change Google. */
export const placeInSections = (program: Command) => {
  for (const command of program.commands) {
    const section = SECTIONS[command.name()]
    if (section) inSection(command, section)
    if (command.name() === "events")
      for (const child of command.commands)
        inSection(child, metaOf(child).effects?.remote === "write" ? "write" : "read")
  }
}
