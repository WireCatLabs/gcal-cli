### Fixed

- **Built on @wirecat/cli-core 3.12.0 and @wirecat/cli-base 3.2.5** (were 3.9.0 and 3.2.4). A sync run by WireCat
  Desktop shows its progress there, and this CLI reads the store after the newest WireCat tools have moved it to
  version 89, so it keeps working beside them.
