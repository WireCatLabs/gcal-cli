### Fixed

- **`meetings sync --since-time` later than the last sync loses nothing** (cli-core 3.23.0). The calls between the two
  were never fetched. A call that failed in the first sync is tried again, and a sync that stops at its deadline goes
  on from the first call it did not reach.
- **An event moved to another calendar is never missing from both in the local store**, and an `events import` that
  stops part way is journaled as `sent` once it made an event (cli-core 3.23.0).
