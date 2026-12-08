# When something goes wrong

A sign-in failed, a calendar is missing or a command was refused. Most fixes take a minute: find what you see, run
the fix, then run your command again. If it now answers without an error, the fix worked.

**On this page:**

1. [Setup and settings](#setup-and-settings)
2. [Sync and missing events](#sync-and-missing-events)
3. [Sign-in problems](#sign-in-problems)
4. [If it still does not work](#if-it-still-does-not-work)

## Setup and settings

| Symptom | What to do |
| --- | --- |
| Not sure what is set up | Run `gcal doctor`. It reads no keyring and uses no network. |
| `gcal` is not found | Open a new terminal, and check that npm's global folder is on `PATH`. |
| "name a profile" | Put the profile first, as in `gcal personal config show`, or set `WCGCAL_PROFILE`. |
| The settings file does not read | `doctor` lists every problem in the file under `config.issues`. Run the `config unset` each one gives, or fix the file by hand. |
| `doctor` lists `files.problems` | Other users of the computer can read `config.json` or enter its folder. Run each `chmod` that `doctor` prints after "to make it private:". `doctor` never changes a file mode itself. |
| `profile.wrong-account` or `profile.same-account` | Each Google account has one profile. Use the profile that account already has, or a new profile name for a new account. |
| `oauth.not-saved` | The sign-in file (`credentials.json` in the config folder, used by `--credential-storage file` and whenever the keyring fails) exists but cannot be read as a sign-in file. Move it aside and sign in again. |
| A write is refused | The profile's permissions or `WCGCAL_READ_ONLY` stop it; see [settings](configuration.md#permissions). |

## Sync and missing events

| Symptom | What to do |
| --- | --- |
| A calendar shared with you is missing | Only the calendars you own sync at first. Run `gcal personal calendars list`, find the calendar's id, then `gcal personal calendars sync 3` with that id. The next `sync` copies its events. |
| An event older than a year or more than three months ahead is missing | The copy covers only that span. Search Google itself: `gcal personal search events --backend server quarterly review`. |
| The sync answers `state: "partial"` | A big first sync goes on over several runs. Run the command the answer ends with, the same `sync` again, until the state is no longer `partial`. Nothing is lost between runs. |
| The sync answers `meta.complete: false` with a `sync.partial` issue | One calendar or feed failed and the others were saved. `hint` names the failed ones. Run `sync` again; it is safe. |
| `calendars busy` lists a person under `unknown` | Their calendar is not shared with you or your organisation, so Google does not show their busy times. Ask them to share it, or book from the slots of the others. |
| A new event does not show in `events list` | The list reads the copy on your computer. Run `gcal personal sync`, then list again. |

## Sign-in problems

These come up while you [make your own Google app](installation.md#make-your-own-google-app) and sign in with it.
A row that says "in the browser" is Google's page; the other texts are what `gcal` prints.

| Symptom | Cause and fix |
| --- | --- |
| `doctor` shows `oauth_client.client: null` | `doctor` gives the reason: usually `WCGCAL_GOOGLE_CLIENT_SECRET` is set without `WCGCAL_GOOGLE_CLIENT_ID`. Set the ID too, or unset the secret so that `gcal` signs in through WireCat's app. A profile already signed in still works: its sign-in keeps its app. |
| "your Google app has no secret here" | You named your own app with `--client-id`, `WCGCAL_GOOGLE_CLIENT_ID` or `google_client_id`, but `WCGCAL_GOOGLE_CLIENT_SECRET` is not set. Google refuses a Desktop app without its secret: set it, or pass `--client-file`. |
| "the client file can be read by other users of this computer" | Run the `chmod 600` the message gives, then `session start` again. |
| "could not read a Desktop app OAuth client JSON from the client file" | The file is not a Desktop app client. A **Web application** client's file has the wrong shape. In Google Cloud Console, make a client of type **Desktop app** ([step 6](installation.md#6-make-the-client-and-download-its-file)) and pass its file. |
| Google shows `redirect_uri_mismatch` in the browser | `WCGCAL_GOOGLE_CLIENT_ID` names a Web application client. `gcal` signs in through a local address on your computer, which only a Desktop app client allows. Make a Desktop app client and use its ID and secret. |
| Google shows `deleted_client` or `invalid_client` in the browser, or says the client was not found | The client was deleted, or the client ID is wrong. Google can restore a deleted client within 30 days; otherwise make a new client ([step 6](installation.md#6-make-the-client-and-download-its-file)). |
| "Google sign-in was refused (HTTP …)" right after you allow access | Google refused the client when `gcal` asked for the sign-in. Most often the client secret does not match the client ID, for example after you added a new secret. Download the file with the current secret, and pass it again. |
| Google blocks the sign-in because the app is not verified or you have no access, and `gcal` ends with "Google sign-in timed out" | The app is in **Testing**, and this Google account is not a test user. Add it under **Audience → Test users** ([step 4](installation.md#4-audience)), or publish the app, then run `session start` again. |
| "Google sign-in was declined" | You chose **Cancel** on Google's page. Run `session start` again and allow access. |
| Google shows an "unverified app" page | Your own app has not been through Google's verification, which personal use does not need. Use the link on the page that goes on to the app. If Google refuses WireCat's app instead, use your own app ([steps](installation.md#make-your-own-google-app)). |
| "Google did not grant read access to Calendar" (`oauth.scope-missing`) | Google's consent page lets you untick Calendar. Run the `session start` line the message gives and leave it ticked. "Google did not grant the write permission": leave the events access ticked too, or sign in with `--access read`. |
| "the Google Meet API is turned off for this OAuth project" | Your own app's project has the Meet API off. [Turn it on](https://console.cloud.google.com/apis/library/meet.googleapis.com), wait a few minutes, and run `meetings sync` again. |
| "this profile signed in without access to Google Meet" (`oauth.scope-missing`, grant `meetings`) | The owner runs the `session start` line the message gives; an agent shows it and does not run it. It names the grants the profile holds too, since a new sign-in replaces them. |
| "Google Meet has not finished the transcript yet" | Google makes the transcript after the call. `meetings sync` keeps the call due and reads it next time; nothing to do. If a call holds the sync for 25 days, its answer says so: Google deletes the call 30 days after it ends. |
| "the Google Calendar API is turned off for this OAuth project" | Sign-in worked, but the project's Calendar API is off. [Turn it on](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) in the project of your client, wait a few minutes, and run the command again. |
| "Google sign-in was refused (HTTP 400); … to fix: gcal personal session start" (`oauth.expired`) a week after sign-in | Your app is in **Testing**, where a sign-in ends 7 days after consent ([Google's note](https://developers.google.com/identity/protocols/oauth2#expiration)). Run `session start` again. To stop this, publish the app: see [step 4](installation.md#4-audience). |

## If it still does not work

Run `gcal doctor` and keep its answer, the error code and the profile name, then
[open an issue](https://github.com/WireCatLabs/gcal-cli/issues). Never paste a token, a password or private content
into a support request.
