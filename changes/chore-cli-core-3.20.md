### Changed — may break callers

- **`mcp add` installs a profile that may write without `--allow-writes`.** It says on stderr how many tools may
  write and how to turn writes off. A script that relied on the refusal checks `potential_writes` in the answer.
  `--allow-writes` is still accepted and does nothing. Built on @wirecat/cli-core
  3.20.1 (was 3.19.2).

### Fixed

- **`deny` on a key a command always also checks now refuses that command** in the terminal, in the MCP catalogue
  and on an MCP call, with the fix line, before anything is sent.
