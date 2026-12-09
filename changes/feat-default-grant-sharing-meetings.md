### Changed — may break callers

- **The default sign-in also asks for Google Meet.** `session start` without `--access read` now asks Google to read
  your Google Meet calls (`meetings.space.readonly`) and to make Meet rooms (`meetings.space.created`), so the consent
  screen lists more. You may untick Google Meet there and still sign in. `--grant` now names grants the sign-in must
  not go without. `--access read` asks for the same as before. A sign-in made earlier keeps working: a Meet command
  answers `oauth.scope-missing` with `gcal <profile> session start`, the line to run once. See
  [sign in to Google](../docs/usage.md#sign-in-to-google).
- **An agent over MCP can now read Meet transcripts after the default sign-in.** To keep Meet away from it, untick
  Google Meet on Google's page at sign-in. See [security](../docs/security.md).
