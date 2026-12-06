### Fixed

- **Every `sync` indexes the new events for search by meaning, until its time limit.** `--embed` is no longer needed
  and stays accepted. Without the meaning model the sync still saves the events and answers complete, and names
  `gcal <profile> models download <model>` in `missing` and `next`.
- **Built on @wirecat/cli-core 3.15.5 and @wirecat/cli-base 3.2.10** (were 3.12.0 and 3.2.5). cli-core 3.15.5 is
  what makes every sync embed, and it needs cli-base 3.2.8 or newer. `meetings sync --meeting` also stores the
  meeting's files.
