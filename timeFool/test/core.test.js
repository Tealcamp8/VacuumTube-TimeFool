const assert = require('node:assert/strict')
const test = require('node:test')

const core = require('../packages/core/index.js')

test('clampMinutes keeps a session inside 1 and 600 minutes', () => {
    assert.equal(core.clampMinutes(0), 20)
    assert.equal(core.clampMinutes(-5), 20)
    assert.equal(core.clampMinutes(601), 600)
    assert.equal(core.clampMinutes(15.4), 15)
    assert.equal(core.clampMinutes('30'), 30)
    assert.equal(core.clampMinutes('nope'), 20)
    assert.equal(core.clampMinutes(undefined), 20)
})

test('normalizePresets dedupes, sorts and drops values a session cannot hold', () => {
    assert.deepEqual(core.normalizePresets([ 60, 5, 5, 0, 601, '15' ]), [ 5, 15, 60 ])
    assert.deepEqual(core.normalizePresets([]), [])
    assert.deepEqual(core.normalizePresets('nope'), core.DEFAULT_PRESETS)
    assert.deepEqual(core.normalizePresets(null), core.DEFAULT_PRESETS)
})

test('normalizePresets keeps any minute value, not just the old increments', () => {
    assert.deepEqual(core.normalizePresets([ 7, 13, 47, 600, 1 ]), [ 1, 7, 13, 47, 600 ])
    assert.deepEqual(core.normalizePresets([ 2.4, 89.6 ]), [ 2, 90 ])
})

test('rewindFloor stops rewinding where the video left equals the timer left', () => {
    assert.equal(core.rewindFloor(3600, 600), 3000)
    assert.equal(core.rewindFloor(300, 600), 0)
    assert.equal(core.rewindFloor(0, 300), 0)
    assert.equal(core.rewindFloor(3600, null), 0)
    assert.equal(core.rewindFloor(3600, 0), 3600)
    assert.equal(core.rewindFloor(Number.NaN, 300), 0)
})

test('decide only stops pausing when the video would outlast the timer', () => {
    let state = {
        remainingSec: 600,
        onWatchPage: true,
        allowPausing: false,
        video: {
            id: 'a', durationSec: 1800, ended: false, paused: true,
            currentTime: 60, duration: 1800, startedMsAgo: 60000,
            blocked: false, prompted: false
        }
    }

    //1740 seconds left against a 600 second timer, so pausing would only use up the time
    assert.deepEqual(core.decide(state), [ { type: 'resume', pauseBlocked: true } ])

    //a video that can finish first costs nothing to pause, so it is left alone
    let short = { ...state, video: { ...state.video, durationSec: 300, duration: 300 } }
    assert.deepEqual(core.decide(short), [])
    assert.deepEqual(core.decide({ ...state, allowPausing: true }), [])

    //when the timer is already up the video is resumed whether pausing is allowed or not
    assert.deepEqual(core.decide({ ...state, remainingSec: 0 }), [ { type: 'resume' } ])
})

test('normalizeLayout falls back to the middle of the screen', () => {
    assert.equal(core.normalizeLayout('side'), 'side')
    assert.equal(core.normalizeLayout('center'), 'center')
    assert.equal(core.normalizeLayout(undefined), 'center')
    assert.equal(core.normalizeLayout('nonsense'), 'center')
    assert.deepEqual(core.LAYOUTS, [ 'center', 'side' ])
})

test('createSession stores a timed or an untimed budget', () => {
    assert.deepEqual(core.createSession({ kind: 'minutes', minutes: 15 }, 1000), { minutes: 15, untimed: false, startedAt: 1000 })
    assert.deepEqual(core.createSession({ kind: 'untimed' }, 1000), { minutes: null, untimed: true, startedAt: 1000 })
    assert.deepEqual(core.createSession(null, 1000), { minutes: null, untimed: true, startedAt: 1000 })
})

test('remainingSeconds is measured from the clock, not from a counter', () => {
    let session = { minutes: 10, untimed: false, startedAt: 0 }

    assert.equal(core.remainingSeconds(session, 0), 600)
    assert.equal(core.remainingSeconds(session, 5 * 60 * 1000), 300)
    assert.equal(core.remainingSeconds(session, 11 * 60 * 1000), 0)
    assert.equal(core.remainingSeconds({ minutes: null, untimed: true, startedAt: 0 }, 99000), null)
    assert.equal(core.remainingSeconds(null, 0), null)
    assert.equal(core.remainingSeconds({ minutes: 5 }, 0), null)
})

test('isValidSession rejects anything that cannot describe a budget', () => {
    assert.equal(core.isValidSession({ minutes: 5, untimed: false, startedAt: 0 }), true)
    assert.equal(core.isValidSession({ minutes: null, untimed: true, startedAt: 0 }), true)
    assert.equal(core.isValidSession({ minutes: 5 }), false)
    assert.equal(core.isValidSession({ minutes: 0, untimed: false, startedAt: 0 }), false)
    assert.equal(core.isValidSession('nope'), false)
})

test('shouldShow judges a video by its length only when the length is known', () => {
    assert.equal(core.shouldShow({ durationSec: 599 }, 600), true)
    assert.equal(core.shouldShow({ durationSec: 601 }, 600), false)
    assert.equal(core.shouldShow({ durationSec: 9000 }, null), true)
    assert.equal(core.shouldShow({ durationSec: 9000, live: true }, 60), true)
    assert.equal(core.shouldShow({}, 60), true)
})

test('shouldShow counts a finished video by its full length, not the little left to rewatch', () => {
    assert.equal(core.shouldShow({ durationSec: 7200, percentWatched: 100 }, 600), false)
    assert.equal(core.shouldShow({ durationSec: 7200, percentWatched: 100 }, 7200), true)
    assert.equal(core.shouldShow({ durationSec: 7200, percentWatched: 95 }, 600), true)
})

test('shouldShow ignores watch history when counting videos in progress is off', () => {
    let meta = { durationSec: 7200, percentWatched: 95 }

    assert.equal(core.shouldShow(meta, 600, { includeProgress: true }), true)
    assert.equal(core.shouldShow(meta, 600, { includeProgress: false }), false)
    assert.equal(core.timeLeftIn(meta, { includeProgress: false }), 7200)
})

test('shouldShow judges a partly watched video by the time left in it', () => {
    assert.equal(core.shouldShow({ durationSec: 10800, percentWatched: 95 }, 600), true)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 25 }, 600), false)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 50 }, 600), true)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 100 }, 60), false) //finished videos count from the start
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: null }, 600), false)
})

test('timeLeftIn reports the rest of a video, from its start when it has no history', () => {
    assert.equal(core.timeLeftIn({ durationSec: 1200, percentWatched: 75 }), 300)
    assert.equal(core.timeLeftIn({ durationSec: 9000 }), 9000)
    assert.equal(core.timeLeftIn({ percentWatched: 50 }), null)
})

test('resolveStrings keeps english defaults and applies host translations', () => {
    let strings = core.resolveStrings({ prompt_title: 'Wie lange?', end_leave: '' })

    assert.equal(strings.prompt_title, 'Wie lange?')
    assert.equal(strings.end_leave, core.STRINGS.end_leave)
    assert.equal(strings.ok, 'OK')
})

test('prompts are built from the presets, the remaining time and the strings', () => {
    let strings = core.STRINGS
    let start = core.startPrompt([ 15, 5 ], strings)

    assert.deepEqual(start.options.map((option) => option.value), [ '5', '15', 'custom', 'none' ])
    assert.equal(start.options[0].label, '5 minutes')

    let end = core.endPrompt(61, strings)
    assert.equal(end.message, 'You have 2 minutes left.')
    assert.deepEqual(end.options.map((option) => option.value), [ 'continue', 'leave' ])

    let custom = core.customPrompt(20, strings)
    assert.equal(custom.options[0].adjustable, true)

    assert.deepEqual(core.timeUpDialog(strings).options, [ { label: 'OK', value: 'ok' } ])
})
