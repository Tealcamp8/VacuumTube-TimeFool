# timeFool

A watch-time budget for YouTube TV. You pick how long you want to watch for, only videos that fit are shown, and when a video ends it tells you how much time is left and asks whether to leave. The timer never cuts a video short: if the budget runs out mid-video, the video finishes first.

timeFool started as a feature inside VacuumTube. It lives here as its own project so it can be developed, tested and shipped on its own, and so other hosts can reuse the same rules.

## Layout

```
packages/
  core/            pure rules: session maths, presets, filtering decisions,
                   playback policy and dialog models. no DOM, no platform APIs,
                   no dependencies.
  youtube-tv/      the youtube.com/tv page layer: tile durations, the feed
                   response filter, the TV-style dialog, watch-page binding.
  host-electron/   Electron shell: config, sessionStorage, quit, toast.
spec/
  behaviour.md     the rules in prose.
  policy-cases.json shared fixtures, the single source of truth for behaviour.
test/              node:test suites for the packages and the fixtures.
```

The layers exist because the shell and the page code change for different reasons. Everything that reads YouTube's page is in `youtube-tv`; only the shell differs.

## Running the tests

```
npm install
npm test
```

`node --test` only, no test framework and no build step. The packages are plain CommonJS that also work as browser scripts (see below).

## Using it from VacuumTube

timeFool is a sibling project, not a folder inside VacuumTube. VacuumTube depends on the packages directly:

```json
"@timefool/core": "file:../timeFool/packages/core",
"@timefool/youtube-tv": "file:../timeFool/packages/youtube-tv",
"@timefool/host-electron": "file:../timeFool/packages/host-electron"
```

Its whole time-limit module is then a wiring file:

```js
const { createElectronHost } = require('@timefool/host-electron')
const { install } = require('@timefool/youtube-tv')

install(createElectronHost({
    configManager, xhrModifiers, ui, ipcRenderer,
    getStrings: () => localeProvider.getLocale().settings.time_limit
}))
```

Config keys are unchanged (`time_limit_enabled`, `time_limit_minutes`, `time_limit_presets`), so existing configs keep working.

## Browser scripts

Each package file is also a plain browser script. It exports through `module.exports` when CommonJS is available, and otherwise assigns to a `globalThis.TimeFool*` namespace, so a content script can load the packages directly with no bundler:

```js
// packages/youtube-tv/install.js
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolYT = {}))
```

A host that loads the packages as content scripts copies them into its own folder; no bundler is needed.

The page layer also understands desktop YouTube: it detects the surface from the url. The TV UI routes
through the hash and uses `ytlr-app`, `.html5-video-player` and `tileRenderer`; desktop youtube uses
`/watch`, `ytd-app`, `#movie_player` and `videoRenderer`/`lengthText`.

## AI disclosure

timeFool applies an idea from Hank Green's ClockwiseTV to YouTube on a TV, and was built with an AI coding assistant. See [AI-DISCLOSURE.md](AI-DISCLOSURE.md) for what that covers and what was verified.
