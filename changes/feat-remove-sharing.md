### Added

- **Share a calendar's free/busy times.** `gcal personal calendars people add primary ana@example.com` lets a colleague
  see when you are busy, never what your events are: gcal gives Google's `freeBusyReader` role and no other.
  `calendars people remove` stops it, and `calendars people list` shows who can see a calendar and how much. A person
  who already has another role, such as `reader`, is refused and keeps it. `add` and `remove` are denied until you
  allow them, because another person sees the result: the refusal names the `config set` line to run. The default
  sign-in asks Google for this (`calendar.acls`), and you may untick sharing on Google's page. See
  [share free/busy times](../docs/usage.md#share-freebusy-times).

### Changed — may break callers

- **No raw sharing methods.** The `api calendar-acl-*` commands, `api call calendar.acl.*` and their MCP tools are
  gone, since they could give anyone full access to a calendar. Use `calendars people` instead.
- **Old sharing keys are ignored.** A saved `permissions.sharing.notify` or `permissions.api.calendar.acl` key no
  longer does anything. gcal still runs, and prints one warning line per key with the line that removes it, for
  example `gcal personal config unset permissions.sharing.notify`. See [security](../docs/security.md).
