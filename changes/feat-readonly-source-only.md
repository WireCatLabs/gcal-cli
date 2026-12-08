### Fixed

- **`meetings repair --yes` stores the languages on cli-core 3.18.0.** gcal opens the store read-only only for a
  command that reads it, or whose only write is a file (`meetings export --output`), as cli-core's `fileOptionOf`
  says; under 3.18.0 its old check matched every local write and the repair failed with "this is a bug".

### Changed — may break callers

- **A `readonly` level stops only a change on Google, and an agent runs local work through `gcal_read`.** Exports,
  `meetings repair` and other commands that change only this computer run under a `readonly` level, and over MCP
  through `gcal_read`; `gcal_write` refuses them and names `gcal_read`. `GCAL_READ_ONLY` still refuses every local
  change. From cli-core 3.18.0.
