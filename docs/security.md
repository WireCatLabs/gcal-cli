# Security

What WireCat CLIs share — the keyring, permissions, MCP and what never reaches a log — is on the
[shared security page](https://wirecat.dev/en/docs/security). This page keeps only what is particular to `gcal`.

`gcal` keeps its settings in `config.json` and its state in the folders `gcal doctor` shows. It talks only to Google,
and asks for your email address, read access to Calendar, access to change events (`calendar.events`, never the
full `calendar` scope that empties and deletes calendars), who can see a calendar (`calendar.acls`), read access to
your Google Meet calls (`meetings.space.readonly`) and the Meet rooms `gcal` makes (`meetings.space.created`): nothing
more. You may untick sharing and Google Meet on Google's page. `session start --access read` asks for read access to
Calendar alone, and `--access read --grant meetings` adds read access to your Google Meet calls. Before the browser opens, `session start` prints what it asks for. The table is in [sign in to Google](usage.md#sign-in-to-google).

Google Meet participant names and transcripts are written by other people. `gcal` marks them untrusted for an agent,
and keeps the Drive files Google made by their id only: it never downloads them.

With the default sign-in, an agent over MCP shares your calendar without asking you, unless
`permissions.api.calendar.acl` is `deny`. Sharing is `ask` by default, and over MCP no one is there to answer the
question, so `ask` lets it run. An agent connected through `gcal personal mcp serve` can then share a calendar with
any address, make it public, or remove someone. An agent cannot
have Google mail the person it shares with: that needs `sharing.notify`, which is `deny`. It can still share in
silence, with `--send-notifications false`. To decide every share yourself, run
`gcal personal config set permissions.api.calendar.acl deny`, or untick sharing on Google's page at sign-in.

Giving a calendar to another account and deleting a whole calendar are `deny` until you allow them. Giving one away
also works only for a Google Workspace administrator, and only when the sign-in has a permission `gcal` does not ask
for. Emptying a calendar is never offered to an agent.

`events remind -- <program>` runs a program of yours on this computer, once per meeting that starts soon. It is
`deny` until you run `gcal personal config set permissions.events.remind.hook allow`; `--yes` does not lift it, and
`WCGCAL_READ_ONLY` refuses it at any level. No MCP tool offers `events remind`. The program starts without a shell, and
the event comes as JSON on its standard input: the title, place and description are written by whoever sent the
invitation, so they never reach a command line where a shell could run them. Your program must treat them as data
too. Its environment is that of the `gcal` run, plus `WCGCAL_EVENT` and `WCGCAL_PROFILE`.

`schedule command` installs a timer (systemd, launchd or Task Scheduler) that runs `gcal` on its own, with no
terminal. The timer runs `gcal schedule exec <file>`, and the schedule file in the state folder holds the words, the
profile and your `PATH`, never a credential. Installing a timer does not lift `events.remind.hook`: each run checks it
again. `WCGCAL_READ_ONLY` refuses `schedule command`, `remove`, `run` and `exec`. Over MCP, as in every WireCat tool,
an agent can list schedules and run one under the keys `schedule.run` and `schedule.exec` (`ask` by default);
`mcp.authority` (`deny` by default) keeps it from installing, removing, pausing or resuming one.

A feed `calendars add` follows is kept by its address, and a published calendar's address often holds a private
token. `gcal` keeps the profile's feeds in the system keyring, under the service `gcal-cli` and the account
`feeds:<profile>`, or in `credentials.json` (mode 600) where the profile's sign-in is kept in the file. No answer,
error, log or run record shows the address: the run record stores it as `[redacted]`, and an error names the feed by
its calendar id and the server's HTTP status. `gcal` reads a feed over `https://` or `http://`, follows at most 5
redirects and only to `https://`, reads at most 10 MB and waits at most 30 seconds. An `http://` address sends the
feed and its token unencrypted, so `calendars add` warns once on stderr. A feed's text is somebody else's, as an
invitation's is: MCP marks feed events and feed names untrusted. The `ETag` and `Last-Modified` a feed's server sent
are kept in the store, beside the calendar's sync state, and hold nothing of the address. `calendars remove` deletes
the address, and the feed's events from the store.

The Google sign-in is kept in the system keyring, under the service `gcal-cli`, one entry per profile. That entry also
holds your OAuth client's ID and secret, so refreshing the sign-in does not need the client file again. Google says a
Desktop app's client secret is not confidential, but `gcal` still never prints it. No command, error, log or run record
shows a token or the client secret; the address of the sign-in page holds neither. `session end` removes the entry.
A run with moved folders (`WCGCAL_CONFIG_DIR`, `WCGCAL_STATE_DIR` or another `HOME`) reads that entry but never changes
it: its own sign-in goes to a separate entry, `gcal-cli:<config folder>`, and its `session end` removes only that one.

When the keyring fails, or with `session start --credential-storage file`, the same entry goes to `credentials.json` in
`gcal`'s config folder instead, mode 600: anyone who can read your files as you can read the sign-in. `gcal` says so
once on stderr and never asks. Choose the file only where no keyring works.

`gcal` refuses an OAuth client file that other users of the computer can read. The account's email address is saved in
`gcal`'s state folder, readable by you only, so `session status` can answer without the network.

A run record keeps the command line as you typed it, so `gcal runs show` tells you what was run. A secret is still
stored as `[redacted]`: an option named like a token or password, a password in a link, a long opaque string. A
phone number is replaced by `[redacted]` inside the word you typed, message text included: one written with its "+" and
country code, or 11 to 15 digits in a row, so a long id of that length is hidden as well. To keep none of the words
you type, run `gcal personal config set record_input false`.

A secret is also found by what it looks like, in a run record and in a kept error message: a token in a known
format (GitHub, OpenAI, Slack, AWS, Stripe, npm and the like), a `Bearer` credential, a random-looking string of 20 or
more characters, and a random-looking run of 20 or more lower-case hex characters, such as a hex key or a full commit
hash. The value after a secret name is hidden too, whether it follows `=`, `:` or a space: `password=`, `API_TOKEN=`,
`password hunter2`, `pin 1234`. Some secrets look like ordinary words and stay: a value of letters only after a
secret name and a space (`pin this message` stays), a hex key in upper case, a short commit hash or a UUID, a short
password typed without a secret name before it, and a secret inside a link or a file path unless it is in a known
format or after a secret name.

`config.json` is saved readable by you only (`0600`), and its folder is created for you only (`0700`). A file or
folder made by an older version may be open to other users of the computer: `gcal doctor` lists each under
`files.problems` and prints the `chmod` that fixes it. Windows is not checked. Report a vulnerability as [SECURITY.md](https://github.com/WireCatLabs/gcal-cli/blob/main/SECURITY.md)
says.
