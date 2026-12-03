const assert = require('node:assert/strict')
const test = require('node:test')

const { pruneResponse } = require('../packages/youtube-tv/filter.js')

function videoTile(id, durationText) {
    return {
        tileRenderer: {
            contentId: id,
            contentType: 'TILE_CONTENT_TYPE_VIDEO',
            header: {
                tileHeaderRenderer: {
                    thumbnailOverlays: [
                        { thumbnailOverlayTimeStatusRenderer: { text: { simpleText: durationText }, style: 'DEFAULT' } }
                    ]
                }
            }
        }
    }
}

function shelf(items) {
    return { shelfRenderer: { content: { horizontalListRenderer: { items } } } }
}

function resumeTile(id, durationText, percent) {
    let item = videoTile(id, durationText)
    item.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays.push({
        thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: percent }
    })

    return item
}

function tileIds(shelfItem) {
    return shelfItem.shelfRenderer.content.horizontalListRenderer.items.map((item) => item.tileRenderer.contentId)
}

test('pruneResponse keeps videos that fit and drops the ones that do not', () => {
    let response = {
        contents: [
            shelf([ videoTile('short', '5:00'), videoTile('long', '20:00') ])
        ]
    }

    let seen = new Map()
    let pruned = pruneResponse(response, 600, { onDuration: (id, seconds) => seen.set(id, seconds) })

    assert.deepEqual(pruned.contents[0].shelfRenderer.content.horizontalListRenderer.items.map((item) => item.tileRenderer.contentId), [ 'short' ])
    assert.equal(seen.get('short'), 300)
    assert.equal(seen.get('long'), 1200)
})

test('pruneResponse removes a shelf whose videos were all too long', () => {
    let response = {
        contents: [
            shelf([ videoTile('long', '20:00') ]),
            shelf([ videoTile('short', '2:00') ])
        ]
    }

    let pruned = pruneResponse(response, 300)

    assert.equal(pruned.contents.length, 1)
    assert.equal(pruned.contents[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.contentId, 'short')
})

test('pruneResponse drops tiles with no known duration', () => {
    let live = videoTile('live', 'LIVE')

    let response = { contents: [ shelf([ live, videoTile('short', '1:00') ]) ] }
    let pruned = pruneResponse(response, 300)

    assert.deepEqual(pruned.contents[0].shelfRenderer.content.horizontalListRenderer.items.map((item) => item.tileRenderer.contentId), [ 'short' ])
})

test('pruneResponse walks nested grids and leaves everything else alone', () => {
    let response = {
        contents: [
            { gridRenderer: { items: [ videoTile('long', '30:00'), videoTile('short', '3:00') ] } },
            { sectionListRenderer: { contents: [ shelf([ videoTile('short', '4:00') ]) ] } }
        ]
    }

    let pruned = pruneResponse(response, 600)

    assert.equal(pruned.contents[0].gridRenderer.items.length, 1)
    assert.equal(pruned.contents[1].sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items.length, 1)
})

test('pruneResponse judges a partly watched video by the time left in it', () => {
    let response = { contents: [ shelf([
        resumeTile('mostly-watched', '1:00:00', 95),
        resumeTile('barely-started', '1:00:00', 5),
        videoTile('unwatched-long', '1:00:00')
    ]) ] }

    let pruned = pruneResponse(response, 600)

    assert.deepEqual(tileIds(pruned.contents[0]), [ 'mostly-watched' ])
})

test('pruneResponse judges partly watched videos by their full length when the option is off', () => {
    let response = { contents: [ shelf([ resumeTile('mostly-watched', '1:00:00', 95) ]) ] }

    let pruned = pruneResponse(response, 600, { includeProgress: false })

    assert.equal(pruned.contents.length, 0)
})

test('pruneResponse handles empty and malformed trees', () => {
    assert.equal(pruneResponse(null, 300), null)
    assert.deepEqual(pruneResponse([], 300), [])
})

function videoRenderer(id, text) {
    return { videoRenderer: { videoId: id, lengthText: { simpleText: text } } }
}

test('pruneResponse filters desktop search results', () => {
    let response = {
        contents: [ { itemSectionRenderer: { contents: [ videoRenderer('long', '30:00'), videoRenderer('short', '3:00') ] } } ]
    }

    let seen = new Map()
    let pruned = pruneResponse(response, 600, { onDuration: (id, seconds) => seen.set(id, seconds) })

    assert.deepEqual(pruned.contents[0].itemSectionRenderer.contents.map((item) => item.videoRenderer.videoId), [ 'short' ])
    assert.equal(seen.get('long'), 1800)
})

test('pruneResponse filters desktop rich items and keeps videos without a length', () => {
    let response = {
        contents: [ { richGridRenderer: { contents: [
            { richItemRenderer: { content: { videoRenderer: { videoId: 'long', lengthText: { simpleText: '1:00:00' } } } } },
            { richItemRenderer: { content: { videoRenderer: { videoId: 'short', lengthText: { simpleText: '2:00' } } } } },
            { richItemRenderer: { content: { reelItemRenderer: { videoId: 'clip' } } } }
        ] } } ]
    }

    let pruned = pruneResponse(response, 300)
    let ids = pruned.contents[0].richGridRenderer.contents.map((item) =>
        item.richItemRenderer.content.videoRenderer?.videoId ?? 'clip')

    assert.deepEqual(ids, [ 'short', 'clip' ])
})

test('pruneResponse drops a desktop grid whose videos were all too long', () => {
    let response = { contents: [ { gridRenderer: { items: [ videoRenderer('long', '40:00') ] } } ] }

    assert.equal(pruneResponse(response, 300).contents.length, 0)
})
