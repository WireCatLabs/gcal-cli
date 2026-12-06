### Fixed

- **Every `sync` indexes the new events for search by meaning, until its time limit.** `--embed` is no longer needed
  and stays accepted. Without the meaning model the sync still saves the events and answers complete, and names
  `gcal <profile> models download <model>` in `missing` and `next`.
