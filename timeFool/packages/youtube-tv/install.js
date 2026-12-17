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
        layout: () => core.normalizeLayout(config().layout),
        tv: host.isTv === true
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
    let pressHandler = null
    let keyHandler = null
    let previewBar = null
    let previewObserver = null
    let measuredBar = null //the bar whose cursor geometry is cached
    let measuredWindowSize = ''
    let measuredWidth = 0
    let measuredRootFont = 16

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
            host.report?.('reloading for new session')
            if (host.reload) host.reload()
            else location.reload()
        }

        //the host saves the session synchronously, so the reload can follow straight away
        setTimeout(reload, 50) //so the feeds are fetched with the chosen length
    }

    function startSession(choice) {
        host.report?.('session started ' + JSON.stringify(choice))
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
        if (!document.body) return false

        let classes = document.body.className || ''
        if (/WEB_PAGE_TYPE_(ACCOUNT_SELECTOR|SIGN_?IN|LOGIN)/i.test(classes)) return true
        if (document.querySelector('ytlr-account-selector, ytlr-sign-in, ytlr-signin, ytlr-login')) return true

        return false
    }

    //the tv home screen has tiles or shelves. the sign-in and profile screens have neither,
    //so waiting for this keeps the prompt off those screens
    function hasTvContent() {
        if (isAccountSelectorPage()) return false
        if (document.querySelector('ytlr-tile-renderer, ytlr-thumbnail-details, ytlr-shelf-renderer, ytlr-video-tile')) return true

        return !!document.querySelector('video')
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
        host.report?.('prompt shown at ' + location.pathname + location.hash + ' body=' + (document.body ? document.body.className : ''))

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

        if (!hasTvContent()) return //still on the sign-in or profile screen

        if (sawAccountSelector) {
            if (!leftAccountSelectorAt) leftAccountSelectorAt = now()
            if (now() - leftAccountSelectorAt < PROMPT_DELAY_MS) return //let the home screen finish appearing
        } else if (now() - startedAt < PROMPT_DELAY_MS) {
            return
        }

        showStartPrompt()
    }

    function leave() {
        if (leaving) return

        leaving = true
        host.report?.('leaving app')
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
            try {
                let playing = videoElement?.play?.()

                if (playing && typeof playing.catch === 'function') {
                    playing.catch((err) => {
                        console.error('[timeFool] Failed to resume the video', err)
                    })
                }
            } catch (err) {
                console.error('[timeFool] Failed to resume the video', err)
            }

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

    //the earliest position the bar may be moved to: where the rest of the video would equal the
    //time left on the timer, or null when rewinding is free
    function earliestPosition() {
        if (!limitRewind()) return null

        let limit = remaining()
        let duration = videoElement?.duration

        if (limit === null || !Number.isFinite(duration) || duration <= 0) return null

        let floor = core.rewindFloor(duration, limit)
        return floor > 0 ? floor : null
    }

    //leanback seeks through the player api, so the clamp goes there as well as on the seeked event.
    //the player is replaced between videos, so it is bound again for each one
    function bindSeekLimit() {
        let player = document.querySelector('.html5-video-player')
        if (!player || player.__timefoolSeekLimited) return

        player.__timefoolSeekLimited = true

        for (let method of [ 'seekTo', 'seekBy' ]) {
            if (typeof player[method] !== 'function') continue

            let original = player[method]

            player[method] = function (seconds, ...rest) {
                let floor = earliestPosition()

                if (floor !== null) {
                    if (method === 'seekTo' && Number(seconds) < floor) {
                        seconds = floor
                    } else if (method === 'seekBy' && Number(seconds) < 0) {
                        let position = videoElement?.currentTime

                        if (Number.isFinite(position) && position + Number(seconds) < floor) {
                            seconds = floor - position
                        }
                    }
                }

                return original.call(this, seconds, ...rest)
            }
        }
    }

    //leanback moves the playhead through the video element itself when it confirms a seek, so the
    //earliest position is enforced there too: anything assigned below it lands on it instead
    function bindTimeLimit(video) {
        if (!video || video.__timefoolTimeLimited) return

        let descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')
        if (!descriptor || !descriptor.get || !descriptor.set) return

        video.__timefoolTimeLimited = true

        Object.defineProperty(video, 'currentTime', {
            configurable: true,
            enumerable: descriptor.enumerable,
            get() {
                return descriptor.get.call(this)
            },
            set(seconds) {
                let duration = this.duration
                let limit = remaining()

                if (limitRewind() && limit !== null && Number.isFinite(seconds) && Number.isFinite(duration) && duration > 0) {
                    let floor = core.rewindFloor(duration, limit)

                    if (floor > 0 && Number(seconds) < floor) seconds = floor
                }

                descriptor.set.call(this, seconds)
            }
        })
    }

    function scrubBar() {
        return document.querySelector('ytlr-progress-bar')
    }

    //the playhead is moved by a transform, in rem or in px depending on who wrote it last
    function playheadOffsetPx(head, rootFont) {
        let transform = head.style.transform || ''

        let rem = /translateX\(([-\d.]+)rem\)/.exec(transform)
        if (rem) return Number(rem[1]) * (Number.isFinite(rootFont) && rootFont > 0 ? rootFont : 16)

        let px = /translateX\(([-\d.]+)px\)/.exec(transform)
        if (px) return Number(px[1])

        let matrix = /matrix\(([^)]+)\)/.exec(getComputedStyle(head).transform)
        return matrix ? Number(matrix[1].split(',')[4]) : NaN
    }

    //the slider's width and the root font size only change when the window does, so they are
    //measured once per bar and window size rather than for every movement of the cursor. Measuring
    //them here would otherwise force a layout on each pointer move while scrubbing
    function scrubMetrics(bar) {
        if (!bar) return null

        let head = bar.querySelector('ytlr-playhead')
        //videos with chapters render the filmstrip bar, which has no slider of its own
        let slider = bar.querySelector('[idomkey="slider"]') || bar.querySelector('[idomkey="progress-bar"]')
        let label = bar.querySelector('[idomkey="elapsedTime"]')

        if (!head || !slider) return null

        let size = `${window.innerWidth}x${window.innerHeight}`

        if (bar !== measuredBar || size !== measuredWindowSize) {
            let width = slider.getBoundingClientRect().width
            let rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize)

            if (!(width > 0)) return null

            measuredBar = bar
            measuredWindowSize = size
            measuredWidth = width
            measuredRootFont = Number.isFinite(rootFont) && rootFont > 0 ? rootFont : 16
        }

        return { head, label, width: measuredWidth, rootFont: measuredRootFont }
    }

    //where the bar's cursor is: the preview while scrubbing, otherwise the video's own position
    function playheadSeconds(bar) {
        let duration = videoElement?.duration
        let metrics = scrubMetrics(bar)

        if (!metrics || !Number.isFinite(duration) || duration <= 0) return null

        let offset = playheadOffsetPx(metrics.head, metrics.rootFont)
        if (!Number.isFinite(offset)) return null

        return Math.max(0, Math.min(duration, offset / metrics.width * duration))
    }

    function formatClock(seconds) {
        let total = Math.max(0, Math.round(seconds))
        let hours = Math.floor(total / 3600)
        let minutes = Math.floor((total % 3600) / 60)
        let rest = total % 60

        if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`

        return `${minutes}:${String(rest).padStart(2, '0')}`
    }

    function setPlayheadSeconds(bar, seconds) {
        let duration = videoElement?.duration
        let metrics = scrubMetrics(bar)

        if (!metrics || !Number.isFinite(duration) || duration <= 0) return

        metrics.head.style.transform = `translateX(${(seconds / duration * metrics.width).toFixed(3)}px)`

        if (metrics.label) metrics.label.textContent = formatClock(seconds)
    }

    //the preview the bar shows while scrubbing, or null when it is just following the video
    function scrubPreview(bar) {
        let video = videoElement
        if (!video || !video.paused) return null

        let position = playheadSeconds(bar)
        if (position === null) return null
        if (Math.abs(position - video.currentTime) < 0.25) return null //the bar is not previewing

        return position
    }

    //rewinding previews before it seeks: the bar moves its own cursor until the seek is confirmed,
    //so a preview past the earliest position is painted back onto it (and its time label)
    function clampScrubPreview() {
        let video = videoElement
        if (!video || !video.paused) return //the bar only previews a seek while scrubbing
        if (!isEnabled() || !limitRewind()) return

        let duration = video.duration
        let limit = remaining()
        let bar = scrubBar()

        if (!bar || !Number.isFinite(duration) || duration <= 0 || limit === null) return

        let position = scrubPreview(bar)
        if (position === null) return

        let floor = core.rewindFloor(duration, limit)
        if (floor <= 0 || position >= floor - 0.05) return

        setPlayheadSeconds(bar, floor)
    }

    //the bar is rebuilt rather than reused across some pages, so the observer follows it
    function bindScrubPreview() {
        let bar = scrubBar()
        if (bar === previewBar) return

        if (previewObserver) previewObserver.disconnect()

        previewBar = bar
        previewObserver = null

        if (!bar) return

        scrubMetrics(bar) //measure the bar once, instead of on every movement of the cursor
        if (typeof MutationObserver === 'undefined') return

        previewObserver = new MutationObserver((records) => {
            if (previewMoved(records)) clampScrubPreview()
        })
        previewObserver.observe(bar, { attributes: true, childList: true, characterData: true, subtree: true })
    }

    //the bar also changes its own classes and children while it is focused, which is not a move of
    //the cursor: only a change to the playhead or its time label is clamped
    function previewMoved(records) {
        for (let record of records) {
            let target = record.target

            if (target && target.nodeType === Node.TEXT_NODE) target = target.parentNode
            if (!target || !target.closest) continue

            if (target.closest('ytlr-playhead') || target.closest('[idomkey="time-label"]')) return true
        }

        return false
    }

    //the left arrow at the black part of the bar would move the cursor into it, so the press is
    //swallowed there entirely instead of being let through and snapped back afterwards
    function onRewindKey(event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key !== 'ArrowLeft' && event.key !== 'Left' && event.keyCode !== 37) return

        if (dialogHandle.isOpen()) return //the prompt uses the arrows itself
        if (host.isSettingsOpen && host.isSettingsOpen()) return
        if (!isEnabled() || !isWatchPage() || !videoElement) return
        if (!limitRewind()) return

        let target = event.target
        if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName || ''))) return

        let duration = videoElement.duration
        let limit = remaining()

        if (limit === null || !Number.isFinite(duration) || duration <= 0) return

        let floor = core.rewindFloor(duration, limit)
        if (floor <= 0) return

        let position = videoElement.currentTime

        //the playhead only tracks the bar while a scrub previews a seek, and is stale otherwise
        if (videoElement.paused) {
            let bar = scrubBar()
            let preview = bar ? playheadSeconds(bar) : null

            if (preview !== null && Math.abs(preview - videoElement.currentTime) > 0.25) position = preview
        }

        if (position > floor + 0.25) return

        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation?.()
    }

    function installRewindKeys() {
        if (keyHandler) return

        keyHandler = (event) => onRewindKey(event)
        window.addEventListener('keydown', keyHandler, true)
    }

    //a press on the black part of the bar would move the cursor there, so it is stopped instead
    function onRewindPress(event) {
        let bar = event.target?.closest?.('ytlr-progress-bar, ytlr-multi-markers-player-bar-renderer')
        if (!bar) return

        let floor = earliestPosition()
        if (floor === null) return

        let rect = bar.getBoundingClientRect()
        if (!rect.width) return

        let fraction = (event.clientX - rect.left) / rect.width
        if (fraction >= floor / videoElement.duration) return

        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation?.()
    }

    function installRewindPress() {
        if (pressHandler) return

        pressHandler = (event) => onRewindPress(event)
        document.addEventListener('pointerdown', pressHandler, true)
        document.addEventListener('mousedown', pressHandler, true)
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

        bindSeekLimit()
        bindTimeLimit(videoElement)
        bindScrubPreview()
        maybeReloadStaleFeed(limit, onWatchPage)
        showRewindShade(limit, onWatchPage)
        clampScrubPreview()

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

        if (!badge) badge = dialog.createTimerBadge({ container: host.dialogContainer, tv: host.isTv === true })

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
    installRewindPress()
    installRewindKeys()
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
            if (pressHandler) {
                document.removeEventListener('pointerdown', pressHandler, true)
                document.removeEventListener('mousedown', pressHandler, true)
            }
            if (keyHandler) {
                window.removeEventListener('keydown', keyHandler, true)
            }
            if (previewObserver) {
                previewObserver.disconnect()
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
