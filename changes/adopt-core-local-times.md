### Fixed

- **Times show in your own time zone, with the offset.** Text output prints times as `2026-01-15 00:30 +01:00`, and a
  `--compact` row prints the whole date with its year, such as `2026-06-10 14:33 +02:00`, not `06-10 12:33`. A
  `--json` answer keeps every UTC field and adds `<field>_local` beside it, such as `starts_at_local` in
  `calendars busy`, with the zone in `meta.timezone`. This comes with cli-core 3.9.0 and cli-base 3.2.0, which also
  give a shorter first `--help` screen and an index for a long `commands` list.
