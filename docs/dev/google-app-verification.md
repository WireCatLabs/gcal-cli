# WireCat's Google app for gcal: the owner's steps

Only the owner of WireCat's Google Cloud project can do these steps. Agents did the rest: `gcal` reads WireCat's app
from cli-core's `constants.json`, and wirecat.dev's privacy policy has a gcal section.

The owner chose one shared Google app for drive and gcal (NEED-1689, answer A). So these steps add Calendar to the
project that already holds drive's Desktop client, whose branding Google has approved.

## 1. Turn on the Calendar API

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select WireCat's project, the one with drive's
   Desktop client.
2. Open **APIs & Services → Library**, find **Google Calendar API**, and select **Enable**. Without it every call
   fails with `api.disabled`.
3. Find **Google Meet API** there too and select **Enable**, so `meetings` commands work.

## 2. Check branding and audience

Open [Google Auth Platform](https://console.cloud.google.com/auth/overview).

1. **Branding:** keep the approved name and logo. Check that these are set, and change nothing else:
   - Application home page: `https://wirecat.dev/`. It describes gcal and links the privacy policy.
   - Privacy policy: `https://wirecat.dev/en/privacy`. Its "Google Calendar access (gcal)" section is
     `https://wirecat.dev/en/privacy#calendar-access`.
   - Terms of service: `https://wirecat.dev/en/terms`.
   - Authorized domain: `wirecat.dev`, verified in [Search Console](https://search.google.com/search-console) by an
     owner or editor of the project.
2. **Audience:** user type **External**, publishing status **In production**. In Testing, Google issues refresh tokens
   that expire in 7 days, so every user would have to sign in again each week
   ([refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)).

In production and not yet verified, Google shows its "unverified app" page, and the project may get only 100 new users
in total, for its whole life ([Manage App Audience](https://support.google.com/cloud/answer/15549945)). drive and gcal
share this one project, so they share those 100 users too.

## 3. Declare the Calendar scopes

Open **Data Access → Add or remove scopes**, add these five, and save. The Console shows the class of each scope in
that list; Google gives "reading events stored in Google Calendar" as an example of a sensitive scope
([sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)).
Google's Meet page lists both Meet scopes as sensitive
([Meet scopes](https://developers.google.com/workspace/meet/api/guides/authenticate-authorize)).

| Scope | When gcal asks for it |
| --- | --- |
| `https://www.googleapis.com/auth/calendar.readonly` | Every sign-in: sync, search, free/busy, calendar list |
| `https://www.googleapis.com/auth/calendar.events` | Every sign-in unless `--access read`: create, change, delete events, answer invitations |
| `https://www.googleapis.com/auth/calendar.acls` | Every sign-in unless `--access read`: see who can see a calendar, and share its free/busy times with a person or stop |
| `https://www.googleapis.com/auth/meetings.space.readonly` | Every sign-in unless `--access read`, and `--access read --grant meetings`: read the Google Meet calls, who joined, the transcript and its Drive files |
| `https://www.googleapis.com/auth/meetings.space.created` | Every sign-in unless `--access read`: make Google Meet rooms and change the ones gcal made |

`openid` and `email` are asked for too; they are not sensitive. Keep drive's four scopes as they are.

## 4. The Desktop client gcal signs in with

gcal signs in with WireCat's Desktop client in cli-core's `constants.json`, the one drive uses, stored obscured
([cli-core's Constants page](https://github.com/WireCatLabs/cli-core/blob/main/docs/dev/CONSTANTS.md)). A new client,
or a new secret, reaches gcal through a cli-core release and gcal's bump. A sign-in keeps WireCat's client with it, so
one made before the change still refreshes until Google stops accepting the old client.

## 5. Submit the data-access review

Open **Verification Center**, and add the Calendar and Meet scopes to the data-access review. Google takes up to 10 days for
sensitive scopes, and asks for no security assessment: that is for restricted scopes only
([verification requirements](https://support.google.com/cloud/answer/13464321)).

For each scope, a justification. Text to adapt:

> gcal is a command-line tool that runs on the user's own computer. It keeps a local, searchable copy of the user's
> calendars and answers questions about free and busy time. `calendar.readonly` reads the calendar list and events
> for sync, search and free/busy; the narrower `calendar.events.readonly` cannot list calendars.
> `calendar.events` lets the user create, change and delete events and answer invitations. The terminal prints
> what each sign-in asks for before the browser opens, and the user chooses read-only with `--access read` (in WireCat
> Desktop, by turning off "Allow changes"). `calendar.acls` lets the user see who can see a calendar they own and
> share its free/busy times with a person they name, so colleagues can find a time to meet. gcal grants only the
> free/busy role, which shows when the user is busy and never an event's title or details; it never grants, lowers or
> removes any other role. There is no narrower Google scope for this, so gcal's code enforces the limit, and sharing
> is refused until the user allows it in gcal's settings. `meetings.space.readonly` keeps the user's Google Meet calls beside their calendar events: when each call
> took place, who joined, its transcript and the Drive ids of the files Meet made. `meetings.space.created` makes a
> Google Meet room and changes the rooms gcal made, never the settings of the user's other calls. The user may untick
> sharing and Meet on the consent screen and gcal still signs in. No data goes to a WireCat server.

A demonstration video, unlisted on YouTube, in English. Google asks that it show the whole flow, including the OAuth
grant, the app's name and branding, and the full consent screen with the exact scopes; the language selector on the
consent screen set to English. Record:

1. `gcal personal session start` in a terminal, and the browser that opens.
2. The full consent screen, with the three Calendar and two Meet permissions listed.
3. `gcal personal sync`, then `gcal personal search events <a word>`: each scope in use.
4. `gcal personal events create ...` and the new event in Google Calendar, for `calendar.events`.
5. For `calendar.acls`: `gcal personal config set permissions.calendars.people.add allow`, then
   `gcal personal calendars people add primary <a test account>`, then `gcal personal calendars people list primary`,
   and Google Calendar's sharing settings showing that account with "See only free/busy (hide details)".
6. `gcal personal meetings sync`, then `gcal personal meetings list`, for `meetings.space.readonly`.
7. `gcal personal meetings create --yes` and the room it makes, for `meetings.space.created`.
8. `gcal personal session end`.

## 6. After Google approves

1. Sign in with a Google account that was never a test user and check that no "unverified app" page shows.
2. Tell the agents: the docs' "unverified app" notes in `docs/installation.md` and `docs/troubleshooting.md` can go.
