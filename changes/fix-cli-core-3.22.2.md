### Added

- **`store compact` gives the shared store's free pages back to the disk** (cli-core 3.22.2). `--dry-run` says what
  it would free and the disk it needs; `--keep-copy` keeps the old file. It refuses while another process has the
  store open or when the copy would not fit. No store migration.

### Fixed

- **A schedule under systemd survives a Node or package-manager upgrade** (cli-core 3.22.2). The unit named the
  versioned Node and package folders, which the next upgrade removes, and then failed before `gcal` ran. It now starts
  the installer's program link on `PATH`, which an upgrade rewrites.
