### Changed — may break callers

- **Rename `GCAL_*` to `WCGCAL_*`.** From this release gcal reads only the `WCGCAL_` names (`WCGCAL_PROFILE`,
  `WCGCAL_PROFILE_LOCK`, `WCGCAL_CONFIG_DIR`, `WCGCAL_STATE_DIR`, `WCGCAL_CACHE_DIR`, `WCGCAL_READ_ONLY`,
  `WCGCAL_GOOGLE_CLIENT_ID`, `WCGCAL_GOOGLE_CLIENT_SECRET`, `WCGCAL_NO_UPDATE_CHECK`, `WCGCAL_EMBEDDING_DIMS`); the
  old `GCAL_*` names do nothing. A program that `events remind` starts gets `WCGCAL_EVENT` and `WCGCAL_PROFILE`.
  Rename them in your shell profile, scripts, cron jobs and systemd units. Schedules saved before keep running.
  Restart a running `mcp serve` or `mcp server start`.
