//wiring the rules to the youtube.com/tv page. the host supplies everything platform specific:
//configuration, storage, the response hook, toasts and how to leave.
;(function (exports) {
'use strict'

//next is the watch page's own data, but it also carries the end of video suggestions and the
//related list, so it is filtered like a feed (only over-long videos are dropped)
const RESPONSE_PATHS = [ '/youtubei/v1/browse', '/youtubei/v1/search', '/youtubei/v1/next' ]
const GUARD_WINDOW_MS = 10000
const TICK_MS = 500
const SELECTOR_WINDOW_MS = 60000
const PROMPT_DELAY_MS = 1000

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
            tiles: require('./tiles.js'),
            filter: require('./filter.js'),
            dialog: require('./dialog.js')
        }
    }

    return {
        core: globalThis.TimeFoolCore,
        tiles: globalThis.TimeFoolTiles,
        filter: globalThis.TimeFoolFilter,
        dialog: globalThis.TimeFoolDialog
    }
}

/*
host = {
    now?(), getConfig(), getStrings?(), readSession(), writeSession(session),
    onResponse?(handler), toast?(title, text), leave(), reload?(),
    isSettingsOpen?(), dialogContainer?()
}
*/
function install(host) {
    let { core, tiles, filter, dialog } = loadDeps()

    let now = () => (host.now ? host.now() : Date.now())
    let startedAt = now()
    let durations = new Map()
    let blocked = new Set()
    let dialogHandle = dialog.createDialog({
        container: host.dialogContainer,
        layout: () => core.normalizeLayout(config().layout)
    })
    let rewindShade = dialog.createRewindShade ? dialog.createRewindShade() : null

    let promptShown = false
    let sawAccountSelector = false
    let leftAccountSelectorAt = 0
    let activeVideoId = null
    let activeVideoStartedAt = 0
    let videoElement = null
    let endPrompted = false
    let timeUpShown = false
    let leaving = false
    let destroyed = false
    let tick = null
    let feedRemaining = null
    let wasOnWatchPage = false
    let lastFeedReloadAt = 0
    let badge = null
    let badgeVisible = false
    let badgeTimer = null
    let badgeHandler = null

    function strings() {
        return core.resolveStrings(host.getStrings ? host.getStrings() : null)
    }

    function config() {
        return (host.getConfig && host.getConfig()) || {}
    }

    function isEnabled() {
        return config().enabled === true
    }

    function session() {
        return host.readSession ? host.readSession() : null
    }

    function defaultSeconds() {
        return core.clampMinutes(config().defaultMinutes) * 60
    }

    //seconds left, or null when there is no timer. before a length is chosen the default is used
    function remaining() {
        if (!isEnabled()) return null

        let current = session()
        return current ? core.remainingSeconds(current, now()) : defaultSeconds()
    }

    function reloadSoon() {
        let reload = () => {
            if (host.reload) host.reload()
            else location.reload()
        }

        //the host saves the session synchronously, so the reload can follow straight away
        setTimeout(reload, 50) //so the feeds are fetched with the chosen length
    }

    function startSession(choice) {
        host.writeSession(core.createSession(choice, now()))
        reloadSoon()
    }

    function startDefaultSession() {
        if (session()) return

        startSession({ kind: 'minutes', minutes: core.clampMinutes(config().defaultMinutes) })
    }

    //the tv ui routes through the hash, desktop youtube is a normal single page app
    function surface() {
        return location.pathname.startsWith('/tv') ? 'tv' : 'web'
    }

    function isEmbedded() {
        return location.pathname.startsWith('/embed')
    }

    function isWatchPage() {
        if (surface() === 'web') return location.pathname === '/watch'

        return new URL(location.hash.substring(1), location.href).pathname === '/watch'
    }

    function isAccountSelectorPage() {
        return !!document.body && document.body.classList.contains('WEB_PAGE_TYPE_ACCOUNT_SELECTOR')
    }

    function showCustomPrompt() {
        let text = strings()
        let minutes = core.clampMinutes(config().defaultMinutes)

        dialogHandle.open(core.customPrompt(minutes, text), {
            onHorizontal: (direction) => {
                minutes = Math.max(core.MIN_MINUTES, Math.min(core.MAX_MINUTES, minutes + Math.sign(direction)))
                dialogHandle.update(core.customPrompt(minutes, text))
            },
            onSelect: (value) => {
                if (value === 'back') {
                    dialogHandle.close()
                    showStartPrompt(true)
                } else if (value === 'start') {
                    dialogHandle.close()
                    startSession({ kind: 'minutes', minutes })
                }
            },
            onCancel: () => showStartPrompt(true)
        })
    }

    function showStartPrompt(force = false) {
        if (!isEnabled()) return
        if (!force && (promptShown || session())) return

        promptShown = true

        let presets = core.normalizePresets(config().presets)

        dialogHandle.open(core.startPrompt(presets, strings()), {
            onSelect: (value) => {
                dialogHandle.close()

                if (value === 'custom') showCustomPrompt()
                else if (value === 'none') startSession({ kind: 'untimed' })
                else startSession({ kind: 'minutes', minutes: Number(value) })
            },
            onCancel: startDefaultSession
        })
    }

    //offer the prompt once the profile picker is out of the way, or after the app settles when it opens straight into a profile
    function maybePrompt() {
        if (promptShown || session() || !isEnabled()) return
        if (isEmbedded()) return
        if (!document.body) return
        if (host.isSettingsOpen && host.isSettingsOpen()) return

        //desktop youtube has no profile picker of its own, so the prompt follows the page settling
        if (surface() === 'web') {
            if (!document.querySelector('ytd-app')) return
            if (now() - startedAt < PROMPT_DELAY_MS) return

            showStartPrompt()
            return
        }

        if (!document.querySelector('ytlr-app')) return

        if (isAccountSelectorPage()) {
            sawAccountSelector = true
            leftAccountSelectorAt = 0
            return
        }

        if (sawAccountSelector && !leftAccountSelectorAt) {
            leftAccountSelectorAt = now()
        }

        let readyAt = leftAccountSelectorAt || (sawAccountSelector ? 0 : startedAt)
        if (!readyAt || now() - readyAt > SELECTOR_WINDOW_MS) return
        if (now() - readyAt < PROMPT_DELAY_MS) return //let the home screen finish appearing

        showStartPrompt()
    }

    function leave() {
        if (leaving) return

        leaving = true
        host.leave()
    }

    function showTimeUp() {
        if (timeUpShown) return

        timeUpShown = true

        dialogHandle.open(core.timeUpDialog(strings()), {
            onSelect: (value, api) => {
                api.close()
                leave()
            },
            onCancel: leave //the time is up, so there is nothing left to do
        })
    }

    //desktop youtube shows hover previews in feeds, so the main player's video is the only one to follow
    function currentVideo() {
        if (surface() === 'web') return document.querySelector('#movie_player video')

        return document.querySelector('video')
    }

    //the video id comes from the url, because a content script cannot read the page's own player api
    function currentVideoId() {
        if (surface() === 'web') {
            let id = new URLSearchParams(location.search).get('v')
            if (id) return id

            let short = /^\/shorts\/([\w-]+)/.exec(location.pathname)
            return short ? short[1] : null
        }

        return new URL(location.hash.substring(1), location.href).searchParams.get('v')
    }

    function videoDuration(id) {
        if (id && durations.has(id)) return durations.get(id)

        let duration = videoElement?.duration
        return Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : null
    }

    function allowsPausing() {
        return config().allowPausing !== false
    }

    function limitRewind() {
        return config().limitRewind !== false
    }

    function stateFor(limit, onWatchPage) {
        if (!onWatchPage || !videoElement) {
            return { remainingSec: limit, onWatchPage, allowPausing: allowsPausing(), video: null }
        }

        let id = currentVideoId()

        return {
            remainingSec: limit,
            onWatchPage,
            allowPausing: allowsPausing(),
            video: {
                id,
                durationSec: videoDuration(id),
                ended: videoElement.ended,
                paused: videoElement.paused,
                currentTime: videoElement.currentTime,
                duration: videoElement.duration,
                startedMsAgo: id && id === activeVideoId ? now() - activeVideoStartedAt : 0,
                blocked: !!id && blocked.has(id),
                prompted: endPrompted
            }
        }
    }

    function apply(action, state) {
        if (action.type === 'resume') {
            videoElement?.play?.().catch((err) => {
                console.error('[timeFool] Failed to resume the video', err)
            })

            //pausing was only stopped because this video would outlast the timer, so say so
            if (action.pauseBlocked) {
                let text = strings()

                try {
                    host.toast?.(text.pause_blocked_title, text.pause_blocked_text)
                } catch (err) {
                    console.error('[timeFool] Failed to show the pause toast', err)
                }

                showTimerBadge()
            }

            return
        }

        if (action.type === 'block') {
            let id = state.video?.id
            if (!id) return

            blocked.add(id)
            currentVideo()?.pause?.()

            let text = strings()

            try {
                host.toast?.(text.blocked_title, text.video_too_long)
            } catch (err) {
                console.error('[timeFool] Failed to show the blocked video toast', err)
            }

            window.history.back()

            setTimeout(() => { //there is nowhere to go back to, so leave instead
                if (isWatchPage() && remaining() !== null) leave()
            }, 1000)

            return
        }

        if (action.type === 'end-prompt') {
            endPrompted = true

            dialogHandle.open(core.endPrompt(state.remainingSec, strings()), {
                onSelect: (value, api) => {
                    api.close()
                    if (value === 'leave') leave()
                },
                onCancel: () => {} //stay on the app, the session keeps running
            })

            return
        }

        if (action.type === 'time-up') showTimeUp()
    }

    let endedVideo = null
    let seekVideo = null

    //catch the end of a video as it happens rather than on the next tick, since desktop autoplays the next one quickly
    function bindEnded(video) {
        if (video === endedVideo) return

        endedVideo?.removeEventListener('ended', onEnded)
        endedVideo = video || null
        endedVideo?.addEventListener('ended', onEnded)
    }

    function onEnded() {
        if (destroyed) return

        runTick()
    }

    //bring a rewind back forward when it goes further back than the time left
    function bindSeeked(video) {
        if (video === seekVideo) return

        seekVideo?.removeEventListener('seeked', onSeeked)
        seekVideo = video || null
        seekVideo?.addEventListener('seeked', onSeeked)
    }

    //rewinding stops where the rest of the video would equal the time left on the timer
    function onSeeked() {
        if (!limitRewind() || !videoElement) return

        let limit = remaining()
        let position = videoElement.currentTime
        let duration = videoElement.duration

        if (limit === null || !Number.isFinite(position)) return

        let earliest = core.rewindFloor(duration, limit)
        if (position >= earliest) return

        videoElement.currentTime = earliest
    }

    //black out the part of the progress bar that rewinding can no longer reach
    function showRewindShade(limit, onWatchPage) {
        let duration = videoElement?.duration

        if (!rewindShade || !onWatchPage || !limitRewind() || limit === null) {
            rewindShade?.hide()
            return
        }

        if (!Number.isFinite(duration) || duration <= 0) {
            rewindShade.hide()
            return
        }

        let floor = core.rewindFloor(duration, limit)

        if (floor <= 0) rewindShade.hide()
        else rewindShade.show(floor / duration)
    }

    function runTick() {
        if (destroyed) return

        maybePrompt()

        let limit = remaining()

        if (limit === null) {
            videoElement = null
            endPrompted = false
            bindEnded(null)
            return
        }

        let onWatchPage = isWatchPage()

        if (onWatchPage) {
            videoElement = currentVideo()
            bindEnded(videoElement)
            bindSeeked(videoElement)

            if (videoElement && !videoElement.ended) {
                endPrompted = false

                let id = currentVideoId()
                if (id && id !== activeVideoId) {
                    activeVideoId = id
                    activeVideoStartedAt = now()
                }
            }
        } else {
            videoElement = null
            activeVideoId = null
            endPrompted = false
            bindEnded(null)
            bindSeeked(null)
        }

        maybeReloadStaleFeed(limit, onWatchPage)
        showRewindShade(limit, onWatchPage)

        if (badgeVisible && badge) badge.show(core.timeLeftText(limit, strings()))

        let state = stateFor(limit, onWatchPage)

        for (let action of core.decide(state)) apply(action, state)
    }

    //a feed is built for the budget it was fetched with, so coming back from a video should fetch
    //it again for what is left instead of showing videos for the original limit
    function maybeReloadStaleFeed(limit, onWatchPage) {
        let wasWatching = wasOnWatchPage
        wasOnWatchPage = onWatchPage

        if (!wasWatching || onWatchPage) return
        if (now() - lastFeedReloadAt < 20000) return
        if (!core.feedIsStale(feedRemaining, limit)) return

        lastFeedReloadAt = now()

        if (host.reload) host.reload()
        else location.reload()
    }

    //the remaining time, shown whenever the remote or a pointer is used
    function showTimerBadge() {
        let limit = remaining()
        if (limit === null || limit <= 0) return

        if (!badge) badge = dialog.createTimerBadge({ container: host.dialogContainer })

        badge.show(core.timeLeftText(limit, strings()))
        badgeVisible = true

        if (badgeTimer) clearTimeout(badgeTimer)
        badgeTimer = setTimeout(() => {
            badgeVisible = false
            badge?.hide()
        }, 2500)
    }

    function installBadge() {
        if (badgeHandler) return

        badgeHandler = () => showTimerBadge()
        document.addEventListener('keydown', badgeHandler, true)
        document.addEventListener('pointerdown', badgeHandler, true)
    }

    function installResponseHook() {
        if (!host.onResponse) return () => {}

        return host.onResponse((url, text) => {
            let limit = remaining()
            if (limit === null) return

            //remember the budget this feed was built for, so it can be refetched when it drops
            if (url.startsWith('/youtubei/v1/browse') || url.startsWith('/youtubei/v1/search')) feedRemaining = limit

            //never touch the watch page's own responses, only the feeds it browses from
            if (!RESPONSE_PATHS.some((path) => url.startsWith(path))) return

            try {
                let json = filter.pruneResponse(JSON.parse(text), limit, {
                    onDuration: (id, seconds) => durations.set(id, seconds),
                    includeProgress: config().includeProgress !== false
                })

                return JSON.stringify(json)
            } catch (err) {
                console.error('[timeFool] Failed to filter a response', err)
                return
            }
        })
    }

    let unhook = installResponseHook()
    installBadge()
    tick = setInterval(runTick, TICK_MS)

    return {
        destroy() {
            destroyed = true
            if (tick) clearInterval(tick)
            if (badgeTimer) clearTimeout(badgeTimer)
            if (badgeHandler) {
                document.removeEventListener('keydown', badgeHandler, true)
                document.removeEventListener('pointerdown', badgeHandler, true)
            }
            badge?.destroy()
            rewindShade?.destroy()
            unhook?.()
            dialogHandle.destroy()
        }
    }
}

Object.assign(exports, { install, GUARD_WINDOW_MS, TICK_MS })
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolYT = {}))
