# timeFool behaviour

The single source of truth for what a session does. `policy-cases.json` encodes these rules as fixtures that every implementation runs.

## Session

1. A session is either **timed** (`minutes` between 1 and 600) or **untimed** ("No timer", for live streams, podcasts and music).
2. A timed session stores `{ minutes, startedAt }` and the remaining time is always recomputed from the wall clock, never from a counter. Suspending, throttling or reloading cannot make the budget drift.
3. Remaining time never goes below zero.
4. If the prompt is dismissed without a choice, the session starts with the configured default length.
5. An untimed session disables filtering and every end-of-video prompt.

## The opening prompt

1. The prompt appears after profile selection is out of the way: once the account selector page has been left, or a second after the app settles when it opens straight into a profile.
2. It also appears when the app launches straight into a profile.
3. The prompt is not shown while the host's settings are open, and it is not shown when a valid session already exists.
4. It offers the configured preset times, a custom time, and "No timer".
5. Custom time: up and down between 1 and 600 minutes, one minute per press.

## Filtering

1. Feeds are filtered by video length when a timed session is running: a video whose duration is longer than the time left is removed.
2. A video whose duration is unknown is removed when filtering runs (live and upcoming videos have no duration badge).
3. A shelf whose videos were all removed is removed too, so no empty row is left behind.
4. Only browse and search responses are touched, never the watch page's own responses.

## Playback

1. A video is only judged against the budget when it starts (within 10 seconds), so a session running down can never block something already allowed.
2. A blocked video is paused, the user is told it is too long, and they are sent back. If there is nowhere to go back to, the host is asked to leave.
3. The timer never cuts a video short. If a paused video would outlive the budget, it is resumed.
4. If the budget is already exhausted and a video is paused, it is resumed so it can finish.
5. Pausing can be turned off (a host setting). When it is off, a paused video is resumed, so the budget cannot be paused away.
6. Rewinding can be limited (a host setting). When it is on, a video may only be rewound as far back as the time left, measured from the furthest point watched, so repeated small rewinds cannot add up to more than the budget either.

## End of a video

1. When a video ends, if time is left, the host asks whether to leave or keep watching, and shows how many minutes are left (rounded up).
2. "Keep watching" closes the prompt; the session keeps running and the user is asked again at the next video's end.
3. "Leave" asks the host to leave (quit the app, close the tab).
4. The prompt is shown at most once per video.

## Time up

1. When the budget is exhausted outside a video, the time-up dialog is shown.
2. When the budget is exhausted during a video, nothing happens until the video ends; the time-up dialog is then shown.
3. The time-up dialog has a single "OK" option, and dismissing it also leaves.
4. The time-up dialog is shown at most once per session.

## Presets

1. Presets are deduped, rounded, sorted, and limited to 1–600 minutes; an empty or invalid list falls back to the defaults.
2. Presets and the default length are host configuration, not session state.
