//the rules behind timeFool: how much time is left, what fits in it, and what to do when it runs out.
//no dom, no platform apis and no dependencies, so the same rules run in an electron preload, in a
//content script and in a test.
;(function (exports) {
'use strict'

const DEFAULT_MINUTES = 20
const DEFAULT_PRESETS = [ 5, 10, 15, 20, 30, 45, 60 ]
const MIN_MINUTES = 1
const MAX_MINUTES = 600

//english defaults; a host passes its own translations to resolveStrings
const STRINGS = {
    prompt_title: 'How long do you want to watch for?',
    prompt_message: 'Only videos that fit in the time are shown',
    prompt_option: '{count} minutes',
    prompt_custom: 'Custom...',
    no_timer: 'No timer (live, podcasts, music)',
    custom_title: 'Custom time',
    custom_hint: 'Use the left and right arrows to change the time',
    minutes: '{count} minutes',
    time_left: '{count} min left',
    start: 'Start',
    back: 'Back',
    end_title: 'The video has ended',
    end_message: 'You have {count} minutes left.',
    end_continue: 'Keep watching for {count} minutes',
    end_leave: 'Leave',
    time_up_title: 'The timer you set is up',
    time_up_message: 'The video has finished, so the app will close.',
    ok: 'OK',
    blocked_title: 'Time limit',
    video_too_long: 'This video is longer than the time limit'
}

function fill(text, count) {
    return String(text).replace('{count}', count)
}

//a host can override any of the english strings, and anything missing falls back
function resolveStrings(overrides) {
    let resolved = { ...STRINGS }
    if (!overrides || typeof overrides !== 'object') return resolved

    for (let key of Object.keys(resolved)) {
        if (typeof overrides[key] === 'string' && overrides[key]) resolved[key] = overrides[key]
    }

    return resolved
}

function clampMinutes(value) {
    let minutes = Number(value)
    if (!Number.isFinite(minutes) || minutes <= 0) return DEFAULT_MINUTES

    return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(minutes)))
}

//the times offered in the prompt: deduped, sorted, and limited to what a session can hold
function normalizePresets(value) {
    if (!Array.isArray(value)) return DEFAULT_PRESETS.slice()

    return [ ...new Set(value
        .map((item) => Math.round(Number(item)))
        .filter((item) => Number.isFinite(item) && item >= MIN_MINUTES && item <= MAX_MINUTES)) ]
        .sort((a, b) => a - b)
}

//choice is { kind: 'minutes', minutes } or { kind: 'untimed' }
function createSession(choice, now = Date.now()) {
    if (!choice || choice.kind === 'untimed') {
        return { minutes: null, untimed: true, startedAt: now }
    }

    return { minutes: clampMinutes(choice.minutes), untimed: false, startedAt: now }
}

function isValidSession(session) {
    if (!session || typeof session !== 'object') return false
    if (!Number.isFinite(session.startedAt)) return false
    if (session.untimed === true) return true

    return Number.isFinite(session.minutes) && session.minutes > 0
}

//seconds left in the session, or null when there is no timer (untimed, or no valid session)
function remainingSeconds(session, now = Date.now()) {
    if (!isValidSession(session)) return null
    if (session.untimed === true) return null

    return Math.max(0, Math.round(session.minutes * 60 - (now - session.startedAt) / 1000))
}

//whether a video fits in what is left. unknown or live videos are never judged by length
//where a prompt is shown: in the middle of the screen, or docked as a side bar
const LAYOUTS = [ 'center', 'side' ]

function normalizeLayout(value) {
    return value === 'side' ? 'side' : 'center'
}

//the earliest position a video may be rewound to: rewinding stops where the time left in the
//video would equal the time left on the timer, so the same minutes can't be watched twice
function rewindFloor(durationSec, remainingSec) {
    if (!Number.isFinite(durationSec) || durationSec <= 0) return 0
    if (remainingSec === null || remainingSec === undefined) return 0
    if (!Number.isFinite(remainingSec)) return 0

    return Math.max(0, durationSec - Math.max(0, remainingSec))
}

//the badge shown while browsing: the time left, rounded up to a whole minute
function timeLeftText(remainingSec, strings) {
    let minutes = Math.max(1, Math.ceil((Number(remainingSec) || 0) / 60))

    return fill(strings.time_left, minutes)
}

//whether a feed filtered for filteredSec is out of date now that remainingSec is left
function feedIsStale(filteredSec, remainingSec, minDropSec = 60) {
    if (!Number.isFinite(filteredSec) || !Number.isFinite(remainingSec)) return false

    return filteredSec - remainingSec >= minDropSec
}

//how long a video still has to run: its full length, or the rest of a partly watched one. the resume
//overlay only appears on videos with history, and a finished video has nothing left to offer, so both
//count from the start. options.includeProgress = false ignores history entirely
function timeLeftIn(meta, options) {
    if (!Number.isFinite(meta?.durationSec)) return null
    if (options?.includeProgress === false) return meta.durationSec

    let percent = Number(meta.percentWatched)
    if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) return meta.durationSec

    return meta.durationSec * (1 - percent / 100)
}

function shouldShow(meta, remaining, options) {
    if (remaining === null || remaining === undefined) return true
    if (!meta || meta.live === true) return true
    if (!Number.isFinite(meta.durationSec)) return true

    return timeLeftIn(meta, options) <= remaining
}

/*
everything the playback side needs to decide, in one pure function. the host just applies the actions
in order, so it never re-implements a rule.

state = {
    remainingSec,                 // null = no timer
    onWatchPage,
    video: null | {
        ended, paused, blocked, prompted,
        durationSec, currentTime, duration, startedMsAgo
    }
}
*/
function decide(state) {
    let actions = []
    let remaining = state?.remainingSec

    if (remaining === null || remaining === undefined) return actions

    let video = state.video

    if (!state.onWatchPage || !video) {
        if (remaining <= 0) actions.push({ type: 'time-up' })
        return actions
    }

    if (video.ended) {
        if (video.prompted) return actions

        if (remaining <= 0) actions.push({ type: 'time-up' })
        else actions.push({ type: 'end-prompt', minutes: Math.max(1, Math.ceil(remaining / 60)) })

        return actions
    }

    //the host already paused this video and moved away from it
    if (video.blocked) return actions

    let duration = Number.isFinite(video.durationSec) ? video.durationSec : null
    let startedRecently = Number.isFinite(video.startedMsAgo) && video.startedMsAgo < 10000

    //only judged when a video starts, so a session running down can't block something already allowed
    if (startedRecently && duration !== null && remaining > 0 && duration > remaining) {
        actions.push({ type: 'block' })
        return actions
    }

    let left = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration - (video.currentTime || 0)
        : null

    //pausing can be turned off, but only matters while the video has at least as much left as the
    //timer: a video that can finish first costs nothing to pause, so it is left alone
    if (video.paused && state.allowPausing === false && remaining > 0 && left !== null && left >= remaining) {
        actions.push({ type: 'resume', pauseBlocked: true })
        return actions
    }

    //the timer running out must never cut a video short, so a video paused after it expired is
    //resumed to finish. otherwise pausing is left alone, whether it is allowed or not
    if (video.paused && remaining <= 0) actions.push({ type: 'resume' })

    return actions
}

function startPrompt(presets, strings) {
    let options = normalizePresets(presets).map((minutes) => ({
        label: fill(strings.prompt_option, minutes),
        value: String(minutes)
    }))

    options.push({ label: strings.prompt_custom, value: 'custom' })
    options.push({ label: strings.no_timer, value: 'none' })

    return { title: strings.prompt_title, message: strings.prompt_message, options }
}

function customPrompt(minutes, strings) {
    return {
        title: strings.custom_title,
        message: strings.custom_hint,
        options: [
            { label: fill(strings.minutes, minutes), value: 'value', adjustable: true },
            { label: strings.start, value: 'start' },
            { label: strings.back, value: 'back' }
        ]
    }
}

function endPrompt(remainingSec, strings) {
    let minutes = Math.max(1, Math.ceil(remainingSec / 60))

    return {
        title: strings.end_title,
        message: fill(strings.end_message, minutes),
        options: [
            { label: fill(strings.end_continue, minutes), value: 'continue' },
            { label: strings.end_leave, value: 'leave' }
        ]
    }
}

function timeUpDialog(strings) {
    return {
        title: strings.time_up_title,
        message: strings.time_up_message,
        options: [ { label: strings.ok, value: 'ok' } ]
    }
}

function blockedNotice(strings) {
    return { title: strings.blocked_title, text: strings.video_too_long }
}

Object.assign(exports, {
    DEFAULT_MINUTES,
    DEFAULT_PRESETS,
    MIN_MINUTES,
    MAX_MINUTES,
    LAYOUTS,
    STRINGS,
    fill,
    resolveStrings,
    clampMinutes,
    normalizePresets,
    createSession,
    isValidSession,
    remainingSeconds,
    timeLeftIn,
    normalizeLayout,
    rewindFloor,
    timeLeftText,
    feedIsStale,
    shouldShow,
    decide,
    startPrompt,
    customPrompt,
    endPrompt,
    timeUpDialog,
    blockedNotice
})
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolCore = {}))
