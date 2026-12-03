//reading the duration shown on a TV tile
;(function (exports) {
'use strict'

function textOf(value) {
    if (!value) return ''

    if (typeof value.simpleText === 'string') return value.simpleText

    if (Array.isArray(value.runs)) {
        return value.runs.map((run) => run?.text || '').join('')
    }

    return ''
}

//"9:59" -> 599, "1:02:33" -> 3753, anything that isn't a duration -> null
function parseDuration(text) {
    let match = /^\s*(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?\s*$/.exec(text || '')
    if (!match) return null

    let [ , first, second, third ] = match

    if (third === undefined) {
        return Number(first) * 60 + Number(second)
    }

    return Number(first) * 3600 + Number(second) * 60 + Number(third)
}

//the length of a video tile in seconds, or null when it's unknown (live, upcoming, no badge)
function getTileDuration(tile) {
    if (tile?.contentType !== 'TILE_CONTENT_TYPE_VIDEO') return null

    let overlays = tile.header?.tileHeaderRenderer?.thumbnailOverlays || []

    for (let overlay of overlays) {
        let status = overlay?.thumbnailOverlayTimeStatusRenderer
        if (!status) continue

        if (status.style === 'LIVE' || status.style === 'UPCOMING') return null

        return parseDuration(textOf(status.text))
    }

    return null
}

//how much of a video the resume overlay says has been watched (0-100), or null when there is none.
//youtube only puts this on partly watched videos (the continue watching shelf and search history), and
//nothing else in a feed says how far into a video you are
function watchedPercent(overlays) {
    for (let overlay of overlays || []) {
        let resume = overlay?.thumbnailOverlayResumePlaybackRenderer
        if (!resume) continue

        let percent = Number(resume.percentDurationWatched)
        if (Number.isFinite(percent) && percent > 0) return Math.min(100, percent)
    }

    return null
}

//the watched percentage of a tv tile
function getTileProgress(tile) {
    return watchedPercent(tile?.header?.tileHeaderRenderer?.thumbnailOverlays)
}

//the watched percentage of a desktop renderer, which keeps its overlays on the renderer itself
function getVideoProgress(renderer) {
    return watchedPercent(renderer?.thumbnailOverlays)
}

//desktop renderers (videoRenderer and friends) carry the length as lengthText instead of a tile overlay
function getVideoLength(renderer) {
    if (!renderer) return null

    return parseDuration(textOf(renderer.lengthText))
}

Object.assign(exports, { textOf, parseDuration, getTileDuration, getVideoLength, getTileProgress, getVideoProgress })
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolTiles = {}))
