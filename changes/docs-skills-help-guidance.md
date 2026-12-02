### Fixed

- **The agent skill is shorter and starts with `wcat search all`.** `SKILL.md` keeps the typical flow, the
  boundaries and the common mistakes, and points to its references (`gcal skill show events`, `prepare`,
  `changing`, `meet`, `calendars`, `api`, `mcp`) for the rest. Agents search with wcat first and use `gcal`'s own
  search when wcat is not installed.
- **`gcal --help` names `events prepare`** among the things you can do, in place of the `--read-only` line.
