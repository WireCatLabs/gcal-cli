### Fixed

- **A calendar change that Google made is no longer reported as failed when its answer cannot be read.** Google may
  answer 200 with a cut body, a web page or a shape gcal does not know. `events create|update|move|respond|import`,
  `meetings create|update`, `calendars people add` and `api` writes then ended with `invalid_response` and a `failed`
  line in the send journal, so a repeat made the event twice. They now end with `outcome_unknown` (exit 14); the error
  names the operation id, and `events create --operation-id <id>` finds the event instead of making a second one.
- **`events create --text --operation-id` finds the lost event on a busy calendar too.** It read only the first 250
  changed events; it now reads every page.
