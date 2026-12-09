### Changed — may break callers

- **The default sign-in also asks for sharing and Google Meet.** `session start` without `--access read` now asks
  Google to see and change who can see a calendar (`calendar.acls`), to read your Google Meet calls
  (`meetings.space.readonly`) and to make Meet rooms (`meetings.space.created`), so the consent screen lists more.
  You may untick sharing and Meet there and still sign in. `--grant` now names grants the sign-in must not go without.
  `--access read` asks for the same as before. A sign-in made earlier keeps working: a sharing or Meet command answers
  `oauth.scope-missing` with `gcal <profile> session start`, the line to run once. See
  [sign in to Google](../docs/usage.md#sign-in-to-google).
- **An agent over MCP can now share a calendar and read Meet transcripts after the default sign-in.** Sharing is `ask`,
  and over MCP nobody answers, so it runs. To decide every share yourself, run
  `gcal <profile> config set permissions.api.calendar.acl deny`, or untick sharing and Google Meet on Google's page.
  See [security](../docs/security.md).
