### Fixed

- **`meetings sync` no longer says `complete: true` when a call was not saved whole.** The answer now has
  `complete: false`, `failed` with the number of such calls, and `issues`. The next sync asks for them again.
