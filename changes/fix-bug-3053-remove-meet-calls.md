### Fixed

- **`account remove --delete-data` deletes the profile's Google Meet calls too.** It deleted the calendar's events and
  said the data was gone, while the calls, their participants and transcripts stayed in the store and in search. With
  `--keep-data` the answer names them among what stays.
