### Added

- **`gcal <profile> session status` shows `access` without `--check`.** `access.provider` (`read-write`, `read` or
  `unknown`) comes from the scopes saved on this computer, and `access.wirecat` from the write switches, so no call
  to Google is needed to know whether a sign-in can change events. Before, only `--check` gave it, and `--check`
  fails on an expired sign-in, the usual reason to sign in again. drive's `session status` already answers this way.
