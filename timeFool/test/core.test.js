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

test('rewindFloor keeps a rewind inside the time left', () => {
    assert.equal(core.rewindFloor(600, 300), 300)
    assert.equal(core.rewindFloor(100, 300), 0)
    assert.equal(core.rewindFloor(0, 300), 0)
    assert.equal(core.rewindFloor(600, null), 0)
    assert.equal(core.rewindFloor(600, 0), 600)
    assert.equal(core.rewindFloor(Number.NaN, 300), 0)
})

test('decide resumes a paused video when pausing is turned off', () => {
    let state = {
        remainingSec: 600,
        onWatchPage: true,
        allowPausing: false,
        video: {
            id: 'a', durationSec: 300, ended: false, paused: true,
            currentTime: 60, duration: 300, startedMsAgo: 60000,
            blocked: false, prompted: false
        }
    }

    assert.deepEqual(core.decide(state), [ { type: 'resume' } ])
    assert.deepEqual(core.decide({ ...state, allowPausing: true }), [])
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

test('shouldShow judges a partly watched video by the time left in it', () => {
    assert.equal(core.shouldShow({ durationSec: 10800, percentWatched: 95 }, 600), true)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 25 }, 600), false)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 50 }, 600), true)
    assert.equal(core.shouldShow({ durationSec: 1200, percentWatched: 100 }, 60), true)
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
