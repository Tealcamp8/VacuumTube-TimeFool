const assert = require('node:assert/strict')
const test = require('node:test')

const core = require('../packages/core/index.js')

test('timeLeftText rounds up to whole minutes', () => {
    let strings = core.resolveStrings({})

    assert.equal(core.timeLeftText(600, strings), '10 min left')
    assert.equal(core.timeLeftText(61, strings), '2 min left')
    assert.equal(core.timeLeftText(1, strings), '1 min left')
    assert.equal(core.timeLeftText(0, strings), '1 min left')
})

test('timeLeftText uses a translated string when the host supplies one', () => {
    assert.equal(core.timeLeftText(300, core.resolveStrings({ time_left: '{count} minuto(s)' })), '5 minuto(s)')
})

test('feedIsStale only when the budget dropped by a minute or more', () => {
    assert.equal(core.feedIsStale(1200, 1100), true)
    assert.equal(core.feedIsStale(1200, 1140), true)
    assert.equal(core.feedIsStale(1200, 1180), false)
    assert.equal(core.feedIsStale(1200, 1300), false)
    assert.equal(core.feedIsStale(null, 100), false)
    assert.equal(core.feedIsStale(1200, null), false)
})

test('the youtube-tv package exposes the badge next to the dialog', () => {
    let youtubeTv = require('../packages/youtube-tv/index.js')
    let dialog = require('../packages/youtube-tv/dialog.js')

    assert.equal(typeof dialog.createTimerBadge, 'function')
    assert.equal(typeof youtubeTv.install, 'function')
})
