### Fixed

- **An MCP refusal before the run names its key again.** A command refused over MCP by a `deny` answers with the reason
  `permission.level` and `details.permission`, as the terminal does, so an agent can tell which key to name. Built on
  @wirecat/cli-core 3.20.2 (was 3.20.1).
