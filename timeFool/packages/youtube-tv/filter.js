//removing the videos that no longer fit a session from a browse or search response
;(function (exports) {
'use strict'

function loadCore() {
    try {
        return require('@timefool/core')
    } catch {
        return require('../core/index.js') //if the packages were vendored without node_modules
    }
}

function loadDeps() {
    if (typeof module !== 'undefined' && module.exports) {
        return {
            core: loadCore(),
            tiles: require('./tiles.js')
        }
    }

    return {
        core: globalThis.TimeFoolCore,
        tiles: globalThis.TimeFoolTiles
    }
}

//renderers desktop youtube uses for a video, either directly in a list or wrapped by a rich item
const VIDEO_RENDERERS = [ 'videoRenderer', 'gridVideoRenderer', 'compactVideoRenderer', 'playlistVideoRenderer' ]

function desktopVideo(item) {
    if (!item || typeof item !== 'object') return null

    for (let key of VIDEO_RENDERERS) {
        if (item[key]) return item[key]
        if (item.content?.[key]) return item.content[key]
        if (item.richItemRenderer?.content?.[key]) return item.richItemRenderer.content[key]
    }

    return null
}

/*
walks the whole response instead of listing surfaces, so signed in feeds, grids, continuations and
search results are all covered. never touches the watch page's own responses.

handles both the tv ui (tileRenderer) and desktop youtube (videoRenderer and friends).

options.onDuration(id, seconds) is called for every video that has a duration, so the host can
remember lengths it saw in a feed.

partly watched videos carry a resume overlay with the percentage watched; they are judged by the time
left in them rather than their full length.
*/
function pruneResponse(node, remainingSec, options = {}) {
    let { core, tiles } = loadDeps()
    let seen = options.seen || new WeakSet()

    function walk(current) {
        if (!current || typeof current !== 'object') return current
        if (seen.has(current)) return current
        seen.add(current)

        if (Array.isArray(current)) {
            let kept = []

            for (let item of current) {
                if (item && typeof item === 'object') walk(item) //inner lists first, so empty shelves can be spotted

                let tile = item?.tileRenderer
                if (tile && tile.contentType === 'TILE_CONTENT_TYPE_VIDEO') {
                    let seconds = tiles.getTileDuration(tile)
                    if (seconds === null) continue

                    if (tile.contentId && options.onDuration) options.onDuration(tile.contentId, seconds)
                    //a partly watched video is judged by the time it has left, not its full length
                    let percent = options.includeProgress === false ? null : tiles.getTileProgress(tile)
                    if (!core.shouldShow({ durationSec: seconds, percentWatched: percent }, remainingSec, options)) continue
                }

                //desktop videos know their length from lengthText; ones without it (live, shorts) stay
                let video = desktopVideo(item)
                if (video) {
                    let seconds = tiles.getVideoLength(video)

                    if (video.videoId && seconds !== null && options.onDuration) options.onDuration(video.videoId, seconds)
                    let percent = options.includeProgress === false ? null : tiles.getVideoProgress(video)
                    if (seconds !== null && !core.shouldShow({ durationSec: seconds, percentWatched: percent }, remainingSec, options)) continue
                }

                //a shelf whose videos were all filtered out would render as an empty row
                let horizontal = item?.shelfRenderer?.content?.horizontalListRenderer
                if (horizontal?.items?.length === 0) continue

                if (item?.gridRenderer?.items?.length === 0) continue

                kept.push(item)
            }

            return kept
        }

        for (let key of Object.keys(current)) {
            current[key] = walk(current[key])
        }

        return current
    }

    return walk(node)
}

Object.assign(exports, { pruneResponse })
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolFilter = {}))
