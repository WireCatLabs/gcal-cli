### Fixed

- **No black console windows flash on Windows.** cli-core 3.17.1 (from 3.16.5) starts every program a tool runs
  (PowerShell for schedules and notifications, the model processes, ffmpeg, a background server) with its window
  hidden, and a schedule's Task Scheduler task starts node through a hidden launcher. Under WireCat Desktop each of
  them opened a console window for a moment. A test now fails when a new start in gcal leaves `windowsHide` out.
