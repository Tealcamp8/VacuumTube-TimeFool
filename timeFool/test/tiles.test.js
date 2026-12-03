const assert = require('node:assert/strict')
const test = require('node:test')

const { textOf, parseDuration, getTileDuration, getVideoLength, getTileProgress, getVideoProgress } = require('../packages/youtube-tv/tiles.js')

function tile(overlays, contentType = 'TILE_CONTENT_TYPE_VIDEO') {
    return {
        contentType,
        header: { tileHeaderRenderer: { thumbnailOverlays: overlays } }
    }
}

function timeStatus(text, style = 'DEFAULT') {
    return { thumbnailOverlayTimeStatusRenderer: { text, style } }
}

function resumeOverlay(percent) {
    return { thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: percent } }
}

test('parseDuration reads minute and hour durations', () => {
    assert.equal(parseDuration('9:59'), 599)
    assert.equal(parseDuration('1:02:33'), 3753)
    assert.equal(parseDuration('0:00'), 0)
    assert.equal(parseDuration(' 12:34 '), 754)
})

test('parseDuration rejects values that are not a duration', () => {
    for (let text of [ '', 'LIVE', '12', '1:234', '1:2:3:4', null, undefined ]) {
        assert.equal(parseDuration(text), null)
    }
})

test('textOf reads simpleText and runs', () => {
    assert.equal(textOf({ simpleText: '12:34' }), '12:34')
    assert.equal(textOf({ runs: [ { text: '1' }, { text: ':02' }, { text: ':33' } ] }), '1:02:33')
    assert.equal(textOf(null), '')
})

test('getTileDuration reads the duration badge of a video tile', () => {
    assert.equal(getTileDuration(tile([ timeStatus({ simpleText: '21:53' }) ])), 1313)
    assert.equal(getTileDuration(tile([ timeStatus({ runs: [ { text: '1:02:33' } ] }) ])), 3753)
})

test('getTileDuration skips overlays that are not durations', () => {
    assert.equal(getTileDuration(tile([
        { thumbnailOverlayBadgeRenderer: {} },
        timeStatus({ simpleText: '5:00' })
    ])), 300)
})

test('getTileDuration returns null for live, upcoming and unknown durations', () => {
    assert.equal(getTileDuration(tile([ timeStatus({ simpleText: 'LIVE' }, 'LIVE') ])), null)
    assert.equal(getTileDuration(tile([ timeStatus({ simpleText: 'Soon' }, 'UPCOMING') ])), null)
    assert.equal(getTileDuration(tile([])), null)
    assert.equal(getTileDuration({ contentType: 'TILE_CONTENT_TYPE_VIDEO' }), null)
})

test('getTileDuration ignores items that are not videos', () => {
    assert.equal(getTileDuration(tile([ timeStatus({ simpleText: '10:00' }) ], 'TILE_CONTENT_TYPE_PLAYLIST')), null)
    assert.equal(getTileDuration(null), null)
})

test('getVideoLength reads the lengthText of a desktop renderer', () => {
    assert.equal(getVideoLength({ lengthText: { simpleText: '21:53' } }), 1313)
    assert.equal(getVideoLength({ lengthText: { runs: [ { text: '1:02:33' } ] } }), 3753)
})

test('getVideoLength returns null when a desktop video has no length', () => {
    assert.equal(getVideoLength({}), null)
    assert.equal(getVideoLength({ lengthText: { simpleText: 'LIVE' } }), null)
    assert.equal(getVideoLength(null), null)
})

test('getTileProgress reads the resume overlay of a tv tile', () => {
    assert.equal(getTileProgress(tile([ resumeOverlay(42), timeStatus({ simpleText: '1:02:33' }) ])), 42)
    assert.equal(getTileProgress(tile([ timeStatus({ simpleText: '5:00' }) ])), null)
    assert.equal(getTileProgress(tile([ resumeOverlay(0) ])), null)
    assert.equal(getTileProgress(tile([ resumeOverlay(150) ])), 100)
    assert.equal(getTileProgress(null), null)
})

test('getVideoProgress reads the resume overlay of a desktop renderer', () => {
    assert.equal(getVideoProgress({ thumbnailOverlays: [ resumeOverlay(10) ] }), 10)
    assert.equal(getVideoProgress({ lengthText: { simpleText: '10:00' } }), null)
    assert.equal(getVideoProgress(null), null)
})
