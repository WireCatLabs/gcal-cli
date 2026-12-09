### Removed

- **gcal no longer asks for or changes who can see a calendar.** A calendar shared by mistake leaks every private
  event in it, so sharing is gone: no sign-in asks for `calendar.acls`, and the `api calendar-acl-*` commands,
  `api call calendar.acl.*` and the MCP tools for them are removed. `--grant sharing` now fails and says sharing was
  removed. A sign-in that still holds that access keeps working, and gcal never uses it. The permission keys
  `api.calendar.acl` and `sharing.notify` are gone too. If you saved one, gcal ignores it and prints one warning
  line per key with the line that removes it, for example `gcal personal config unset permissions.sharing.notify`.
  `config set` no longer takes them. Share a
  calendar in Google Calendar itself. See [security](../docs/security.md).
