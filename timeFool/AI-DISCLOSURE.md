# AI disclosure

timeFool was written with the help of an AI coding assistant (Buffy, running in Freebuff/Codebuff). The human directed the design, reviewed every change, and ran the builds; the AI produced the code, tests and documentation drafts from those instructions.

## Origin of the idea

The idea is not mine. It comes entirely from **ClockwiseTV**, the ad-free, human-curated video app for kids that Hank Green founded with Leslie Morgan ([clockwisetv.com](https://www.clockwisetv.com/)). Its central mechanic — pick how long a session lasts, then only be offered videos that fit in the time left — is the whole premise of timeFool.

timeFool is an unaffiliated, open-source experiment that applies that idea to YouTube as it is watched on a TV. It contains no ClockwiseTV code, content, curation or branding, and it is not endorsed by ClockwiseTV or Hank Green.

## Scope

- **AI-assisted:** `packages/core`, `packages/youtube-tv`, `packages/host-electron`, `spec/`, `test/`, and the VacuumTube integration (settings page, config keys, strings, wiring).
- **Human decisions:** the session model (a wall-clock budget, not a countdown), what counts as "fits" (duration at most the time left), the end-of-video and time-up behaviour, the prompt layouts, the rewind and pause rules, and the choice to drop the browser extension.
- **Removed:** an MV3 browser extension was built and then deleted; nothing from it ships.

## Verification

The suite runs with `node --test` (48 tests) and covers the policy fixtures, tile duration parsing, filtering and the session maths. VacuumTube runs it against a packaged AppImage build. Real-hardware behaviour on a TV has not been verified.

## Licence and warranty

MIT, no warranty. AI-assisted code can be wrong in ways its tests do not catch; read it before depending on it.
