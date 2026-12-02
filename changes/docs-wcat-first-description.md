### Fixed

- **The agent skill sends every calendar read to wcat, even a question that names the calendar.** Its description
  keeps sync, free time, briefs, Meet and event changes for `gcal`, and says to find or read an event with
  `wcat search all` first; `gcal`'s own reads are the fallback when wcat is not installed. The typical flow starts with
  `wcat search all` or `wcat events list`, and with no profile or no calendar the agent tries wcat before it says an
  event is not there.
