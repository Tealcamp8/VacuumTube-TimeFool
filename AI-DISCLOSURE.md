# AI disclosure

This fork of [VacuumTube](https://github.com/shy1132/VacuumTube) adds a watch-time-limit feature ("timeFool") that was written with the help of an AI coding assistant (Buffy, running in Freebuff/Codebuff).

## Origin of the idea

The idea is not mine. It comes entirely from **ClockwiseTV**, the ad-free, human-curated video app for kids that Hank Green founded with Leslie Morgan ([clockwisetv.com](https://www.clockwisetv.com/)). Its central mechanic — pick how long a session lasts, then only be offered videos that fit in the time left — is the whole premise of this feature.

This fork is an unaffiliated, open-source experiment that applies that idea to YouTube as it is watched on a TV. It contains no ClockwiseTV code, content, curation or branding, and it is not endorsed by ClockwiseTV or Hank Green.

## What was AI-assisted

- The timeFool packages: the pure rules (`core`), the page layer (`youtube-tv`) and the Electron shell (`host-electron`), including their specs and `node:test` suites.
- The time-limit settings page, the settings plumbing it needs (a text-input row type), the six `time_limit_*` config keys, and the English strings.
- The wiring in `src/preload/modules/time-limit.js` and the `@timefool/*` dependencies.
- The Samsung TV shell in `tv/`: the Tizen app manifest, the Node web service that prepares Cobalt and runs the local proxy, the TV host adapter and settings screen, and the build script that produces `VacuumTube-TV.wgt`, `VacuumTube-TV-Starter.wgt` and `VacuumTube-TV.user.js`.
- The TV preload bridge (`tv/userscript/preload-shim.js`) and the TV settings screen that reuse VacuumTube's upstream preload modules on Cobalt, plus the userstyles endpoint in the TV service and the updates to the Samsung TV docs.

## What was human-directed

- The requirements and the behaviour decisions: the session is a wall-clock budget, videos longer than the time left are hidden, the timer never cuts a video short, rewinding is limited to the time left, pausing can be disabled, and where the prompt appears.
- Review of every change, the settings copy, and the decision to drop the browser extension and the re-sorting experiment.
- Builds and test runs.

## What is not AI-written

The rest of VacuumTube, apart from two intentional local changes: a `leanback-settings` fix for signed-in accounts, and the webhooks work (`src/webhooks.js`, `src/svix-client.mjs`). Everything else is upstream, by shy1132 and contributors, under the project's existing licence.

## Verification, honestly

Unit tests pass (23 in VacuumTube, 48 in the timeFool packages) and the AppImage builds and loads the packages from its asar. The feature has **not** been exercised end to end on a TV or with an account in the environment where it was written, so prompts, filtering and playback behaviour are unproven on real hardware. The Samsung TV build has been built and its proxy and userscript checked locally, but it has not been run on a Samsung TV in the environment where it was written.

## Licence and warranty

This code keeps VacuumTube's MIT licence and comes with no warranty. AI-assisted output can be subtly wrong; read it before relying on it.
