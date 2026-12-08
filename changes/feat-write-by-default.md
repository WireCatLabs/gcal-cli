### Added

- **`session start --access read|write`.** `--access read` signs in to read only. Before the browser opens,
  `session start` prints what it asks for. `--grant write` stays accepted and changes nothing.
- **`session status --check` and the sign-in answer show `access.provider`**: `read-write`, `read` or `unknown`.
  `session status` on a read-only sign-in prints the line that makes it read-write. `access.wirecat` says whether
  WireCat writes are on.
- **Write switches (cli-core 3.17.0).** `gcal config set writes off` stops gcal's writes, `gcal config set
  writes.all off` stops every WireCat tool's. Turning one on works only at a terminal or from WireCat Desktop. A
  sign-in still runs with them off.

### Changed — may break callers

- **A new sign-in asks for write by default.** It asks Google to read your calendars and to create, change and
  delete events (`calendar.events`, never the full `calendar` scope), so Google's consent page asks for more than
  before. Sign-ins made before keep what they hold.
- **A sign-in again keeps every grant the profile holds.** Only `--access read` drops grants: it is a read-only
  sign-in, so it leaves out write and `sharing` and keeps `meetings`. Otherwise `meetings` and `sharing` stay until
  `session end`.
- **A missing Google permission gives one line for the owner to run**, at the end of the message after `to fix: `,
  with the real profile and every grant the profile holds, such as `gcal personal session start --grant meetings`.
  The owner runs it (a terminal, or WireCat Desktop); an agent shows the line and does not run it. The skill says the
  same.
