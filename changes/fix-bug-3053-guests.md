### Fixed

- **`events update --attendee` keeps the answers of the guests who stay.** Google replaces the whole guest list with the
  one it is sent, and gcal sent bare addresses, so a guest who stayed lost the optional mark and could lose their
  answer and comment. gcal now reads the event first and sends each guest who stays as Google holds them.
