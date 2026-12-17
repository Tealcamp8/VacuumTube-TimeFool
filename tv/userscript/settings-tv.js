//the VacuumTube settings screen for the samsung tv shell. the proxy userscript adds an entry to the
//youtube tv settings menu and hooks youtube's command handler to open this screen. it uses the same
//shadow dom (with a scoped css fallback) and remote key handling as timefool's dialog.
;(function () {
'use strict'

const STYLE = `
:host {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 2147483647;
    display: block;
    font-family: 'YouTube Sans', Roboto, Arial, sans-serif;
    font-size: 16px;
    font-weight: 400;
    line-height: normal;
    letter-spacing: normal;
    color: #fff;
    text-align: left;
    cursor: default;
    user-select: none;
}

:host(.vt-hidden) {
    display: none;
}

* {
    box-sizing: border-box;
}

.vt-backdrop {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.82);
}

.vt-panel {
    width: 900px;
    max-width: 88vw;
    max-height: 86vh;
    overflow: auto;
    padding: 40px 44px 40px;
    border-radius: 24px;
    background: #212121;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}

.vt-title {
    font-size: 40px;
    font-weight: 700;
    line-height: 1.2;
}

.vt-subtitle {
    margin-top: 10px;
    font-size: 24px;
    color: #aaaaaa;
}

.vt-intro {
    margin-top: 16px;
    padding: 16px 20px;
    border-radius: 12px;
    background: #2f2b1e;
    color: #e8d9a8;
    font-size: 20px;
    line-height: 1.35;
}

.vt-intro-empty {
    display: none;
}

.vt-list {
    display: flex;
    flex-direction: column;
    margin-top: 22px;
}

.vt-row {
    margin-top: 12px;
    padding: 18px 22px;
    border-radius: 14px;
    background: #2b2b2b;
    transition: background 0.12s ease, color 0.12s ease;
}

.vt-row.vt-focused {
    background: #ffffff;
    color: #212121;
    box-shadow: 0 0 0 2px #ffffff;
}

.vt-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.vt-row-title {
    font-size: 28px;
    font-weight: 600;
}

.vt-row-value {
    font-size: 26px;
    font-weight: 600;
    margin-left: 24px;
    white-space: nowrap;
}

.vt-row-desc {
    margin-top: 6px;
    font-size: 20px;
    color: #aaaaaa;
}

.vt-row.vt-focused .vt-row-desc {
    color: #444444;
}

.vt-hint {
    margin-top: 22px;
    font-size: 22px;
    color: #aaaaaa;
    text-align: center;
}
`

//tv remote key codes. cobalt gives the remote's buttons as key codes only
const TV_KEYS = {
    8: 'Backspace',
    13: 'Enter',
    27: 'Escape',
    32: ' ',
    37: 'ArrowLeft',
    38: 'ArrowUp',
    39: 'ArrowRight',
    40: 'ArrowDown',
    461: 'Escape',
    10009: 'Escape'
}

const DEFAULT_MINUTES = 20
const DEFAULT_PRESETS = [ 5, 10, 15, 20, 30, 45, 60 ]
const MIN_MINUTES = 1
const MAX_MINUTES = 600
const COMMON_PRESETS = [ 5, 10, 15, 20, 30, 45, 60, 90, 120 ]

const SPONSORBLOCK_CATEGORIES = [
    { name: 'sponsor', title: 'Sponsor', desc: 'Paid promotion, paid referrals and direct advertisements' },
    { name: 'selfpromo', title: 'Unpaid/Self Promotion', desc: 'Merchandise, donations and other unpaid self-promotion' },
    { name: 'interaction', title: 'Interaction Reminder (Subscribe)', desc: 'Short reminders to like, subscribe or follow' },
    { name: 'intro', title: 'Intermission/Intro Animation', desc: 'Intervals without actual content, like intros' },
    { name: 'outro', title: 'Endcards/Credits', desc: 'Credits or endcards' },
    { name: 'preview', title: 'Preview/Recap', desc: 'Clips that show what is coming up or repeat earlier content' },
    { name: 'hook', title: 'Hook/Greetings', desc: 'Narrated trailers, greetings and goodbyes' },
    { name: 'filler', title: 'Tangents/Jokes', desc: 'Tangential scenes or jokes not needed for the main content' }
]

const CODECS = [
    { id: 'webm', label: 'WebM' },
    { id: 'vp8', label: 'VP8' },
    { id: 'vp9', label: 'VP9' },
    { id: 'av1', label: 'AV1' }
]

const GUIDE_TABS = [
    { name: 'search', label: 'Search' },
    { name: 'shorts', label: 'Shorts' },
    { name: 'subscriptions', label: 'Subscriptions' },
    { name: 'library', label: 'Library' },
    { name: 'gaming', label: 'Gaming' },
    { name: 'music', label: 'Music' },
    { name: 'news', label: 'News' },
    { name: 'podcasts', label: 'Podcasts' },
    { name: 'movies_and_tv', label: 'Movies & TV' },
    { name: 'live', label: 'Live' },
    { name: 'sports', label: 'Sports' }
]

const RELOAD_KEYS = [
    'low_memory_mode',
    'h264ify',
    'disabled_tabs',
    'unlock_resolution',
    'touch_overlay'
]

function clampMinutes(value, fallback) {
    let minutes = Math.round(Number(value))
    if (!Number.isFinite(minutes) || minutes <= 0) minutes = fallback
    return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, minutes))
}

function normalizePresets(value) {
    if (!Array.isArray(value)) return DEFAULT_PRESETS.slice()

    return [ ...new Set(value
        .map((item) => Math.round(Number(item)))
        .filter((item) => Number.isFinite(item) && item >= MIN_MINUTES && item <= MAX_MINUTES)) ]
        .sort((a, b) => a - b)
}

function formatPresets(list) {
    if (!list.length) return 'None'
    return list.join(', ') + ' min'
}

function countOn(config, keys) {
    return keys.filter((key) => config[key]).length
}

function needsRestart(key) {
    if (RELOAD_KEYS.indexOf(key) !== -1) return true
    return key.indexOf('h264ify_disable_') === 0
}

//adds a VacuumTube category with an action button to the youtube tv settings response
function injectSettingsJson(json) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.items)) return json

    let categories = json.items.filter((item) => item && item.settingCategoryCollectionRenderer)
    if (!categories.length) return json

    for (let item of categories) {
        let category = item.settingCategoryCollectionRenderer
        if (!Array.isArray(category.items)) continue

        category.items = category.items.filter((entry) => entry?.settingReadOnlyItemRenderer?.itemId !== 'ABOUT_OPEN_SOURCE_LICENSES')
    }

    let isKids = false
    try {
        isKids = !!(window.ytcfg && window.ytcfg.data_ && window.ytcfg.data_.INNERTUBE_CLIENT_NAME === 'TVHTML5_FOR_KIDS')
    } catch (err) {}
    if (isKids) return json

    for (let item of categories) {
        let category = item.settingCategoryCollectionRenderer
        if (category.title?.runs?.length) continue

        category.title = { runs: [ { text: 'YouTube' } ] }
    }

    if (json.items.some((item) => item?.settingCategoryCollectionRenderer?.categoryId === 'SETTINGS_CAT_VACUUMTUBE')) return json

    json.items.unshift({
        settingCategoryCollectionRenderer: {
            categoryId: 'SETTINGS_CAT_VACUUMTUBE',
            focused: false,
            title: { runs: [ { text: 'VacuumTube' } ] },
            trackingParams: 'null',
            items: [
                {
                    settingActionRenderer: {
                        title: { runs: [ { text: 'VacuumTube Settings' } ] },
                        summary: { runs: [ { text: 'All VacuumTube settings' } ] },
                        actionLabel: { runs: [ { text: 'Open' } ] },
                        itemId: 'VACUUMTUBE_SETTINGS',
                        trackingParams: 'null',
                        serviceEndpoint: {
                            customAction: {
                                action: 'VACUUMTUBE_OPEN_SETTINGS',
                                parameters: []
                            }
                        },
                        thumbnail: {
                            thumbnails: [ { url: 'https://www.gstatic.com/ytlr/img/parent_code.png' } ]
                        }
                    }
                }
            ]
        }
    })

    return json
}

function scopeCss(css, scope) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{/g, (match, selector) => {
        let parts = selector.split(',').map((part) => {
            part = part.trim()
            if (!part) return part

            part = part.replace(/:host\(([^)]*)\)/g, `${scope}$1`).replace(/:host/g, scope)

            if (part === '*') return `${scope} *`
            if (part.indexOf(scope) !== 0) return `${scope} ${part}`

            return part
        })

        return `\n${parts.join(',\n')} {`
    })
}

function createElement(tag, className, text) {
    let element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    return element
}

function create(options = {}) {
    let open = false
    let stack = [ { page: 'root', index: 0 } ]
    let rows = []
    let host = null
    let shadow = null
    let titleElement = null
    let subtitleElement = null
    let introElement = null
    let listElement = null
    let hintElement = null

    function report(message) {
        try { if (options.report) options.report(message) } catch (err) {}
    }

    function getConfig() {
        return (options.getConfig && options.getConfig()) || {}
    }

    function setConfig(patch) {
        if (options.setConfig) options.setConfig(patch)
    }

    function showToast(title, text) {
        if (typeof options.toast !== 'function') return
        try { options.toast(title, text) } catch (err) {}
    }

    function applyConfig(key, value, restart) {
        setConfig({ [key]: value })
        if (restart || needsRestart(key)) {
            showToast('VacuumTube', 'Restart VacuumTube to apply this change')
        }
    }

    function current() {
        return stack[stack.length - 1]
    }

    function ensureMounted() {
        if (host) return

        host = createElement('div')
        host.id = 'vacuumtube-tv-settings'
        host.className = 'vt-hidden'

        let useShadow = typeof host.attachShadow === 'function'
        if (useShadow) {
            try {
                shadow = host.attachShadow({ mode: 'open' })
            } catch (err) {
                useShadow = false
            }
        }
        if (!shadow) {
            shadow = createElement('div', 'vt-root')
            host.appendChild(shadow)
        }

        let style = document.createElement('style')
        style.textContent = useShadow ? STYLE : scopeCss(STYLE, '.vt-root')

        titleElement = createElement('div', 'vt-title')
        subtitleElement = createElement('div', 'vt-subtitle')
        introElement = createElement('div', 'vt-intro vt-intro-empty')
        listElement = createElement('div', 'vt-list')
        hintElement = createElement('div', 'vt-hint')

        let panel = createElement('div', 'vt-panel')
        panel.appendChild(titleElement)
        panel.appendChild(subtitleElement)
        panel.appendChild(introElement)
        panel.appendChild(listElement)
        panel.appendChild(hintElement)

        let backdrop = createElement('div', 'vt-backdrop')
        backdrop.appendChild(panel)
        backdrop.addEventListener('click', (event) => {
            if (event.target === backdrop) close()
        })

        if (useShadow) {
            shadow.appendChild(style)
            shadow.appendChild(backdrop)
        } else {
            host.appendChild(style)
            shadow.appendChild(backdrop)
        }

        let container = (options.container && options.container()) || document.body || document.documentElement
        container.appendChild(host)
        setHidden(true)
    }

    function setHidden(hidden) {
        if (!host) return
        if (hidden) host.classList.add('vt-hidden')
        else host.classList.remove('vt-hidden')
        if (shadow && shadow.classList) {
            if (hidden) shadow.classList.add('vt-hidden')
            else shadow.classList.remove('vt-hidden')
        }
    }

    function toggleRow(config, key, title, description, extra = {}) {
        let active = config[key] === true
        let row = {
            title,
            description,
            value: active ? 'On' : 'Off',
            adjust: (direction) => applyConfig(key, !active, extra.restart),
            activate: null
        }

        if (extra.page) {
            row.activate = () => openPage(extra.page)
        } else {
            row.activate = () => applyConfig(key, !active, extra.restart)
        }

        return row
    }

    function pageRow(page, title, description, value) {
        return {
            title,
            description,
            value,
            activate: () => openPage(page),
            adjust: null
        }
    }

    function choiceRow(config, key, title, description, choices, formatter, extra = {}) {
        let currentValue = config[key]
        let position = choices.findIndex((value) => value === currentValue || String(value) === String(currentValue))
        if (position === -1) position = 0

        function setPosition(next) {
            let count = choices.length
            let value = choices[((next % count) + count) % count]
            applyConfig(key, value, extra.restart)
        }

        return {
            title,
            description,
            value: formatter(choices[position]),
            activate: () => setPosition(position + 1),
            adjust: (direction) => setPosition(position + direction)
        }
    }

    function buildRows(page, config) {
        if (page === 'general') {
            let result = [
                toggleRow(config, 'pause_on_blur', 'Pause on Blur', 'Pause the video when the app loses focus'),
                toggleRow(config, 'default_guest_mode', 'Default Guest Mode', 'Automatically enter guest mode on launch'),
                toggleRow(config, 'screensaver_enabled', 'Screensaver Dimmer', 'Dim the screen after inactivity when menus are idle or video is paused')
            ]

            if (config.screensaver_enabled === true) {
                result.push(choiceRow(config, 'screensaver_timeout', 'Dim After', 'Minutes of inactivity before dimming', [ 1, 2, 5, 10, 15, 30 ], (value) => value + ' minutes'))
                result.push(choiceRow(config, 'screensaver_dim_percentage', 'Dimming Level', 'How dark the screen gets. 100% turns it fully black', [ 50, 75, 90, 100 ], (value) => value + '%'))
            }

            return result
        }

        if (page === 'playback') {
            let sponsorCount = countOn(config, SPONSORBLOCK_CATEGORIES.map((category) => `sponsorblock_skip_${category.name}`))
            let codecCount = countOn(config, CODECS.map((codec) => `h264ify_disable_${codec.id}`))
            let minutes = clampMinutes(config.time_limit_minutes, DEFAULT_MINUTES)

            return [
                toggleRow(config, 'adblock', 'Block Ads', 'Blocks video and feed ads'),
                Object.assign(toggleRow(config, 'sponsorblock', 'SponsorBlock', 'Skips sponsor segments using a crowdsourced database', { page: 'sponsorblock' }), { value: sponsorCount + ' of ' + SPONSORBLOCK_CATEGORIES.length }),
                toggleRow(config, 'block_continue_watching', 'Block Continue Watching', 'Blocks the "Video paused. Continue watching?" prompt'),
                toggleRow(config, 'dearrow', 'DeArrow', 'Replaces titles and thumbnails with less sensationalized versions'),
                toggleRow(config, 'dislikes', 'Return Dislikes', 'Shows rough dislike counts from community data'),
                Object.assign(toggleRow(config, 'time_limit_enabled', 'Time Limit', 'Ask how long to watch, hide videos that do not fit, and close when the time is up', { page: 'time_limit' }), { value: minutes + ' minutes' }),
                toggleRow(config, 'unlock_resolution', 'Unlock Resolution', 'Allow videos at resolutions above the screen resolution'),
                toggleRow(config, 'remove_super_resolution', 'Remove Super Resolution', 'Removes AI upscaled "Super resolution" qualities'),
                Object.assign(toggleRow(config, 'h264ify', 'Filter Video Codecs', 'Codec filtering options. Changes take effect after a relaunch', { page: 'h264ify' }), { value: codecCount + ' of ' + CODECS.length })
            ]
        }

        if (page === 'appearance') {
            let enabledTabs = GUIDE_TABS.filter((tab) => !(Array.isArray(config.disabled_tabs) ? config.disabled_tabs : []).includes(tab.name)).length
            return [
                toggleRow(config, 'hide_shorts', 'Hide Shorts', 'Hides YouTube Shorts from the homepage'),
                pageRow('guide_tabs', 'Guide Tabs', 'Choose which sidebar guide tabs are shown', enabledTabs + ' of ' + GUIDE_TABS.length),
                toggleRow(config, 'userstyles', 'Custom CSS (Userstyles)', 'Enable CSS files from the vacuumtube-tv-userstyles folder')
            ]
        }

        if (page === 'controls') {
            return [
                toggleRow(config, 'controller_support', 'Controller Support', 'Enables support for game controllers, including navigation and video controls'),
                toggleRow(config, 'touch_overlay', 'Touch Overlay', 'Enables on-screen touch controls when touch input is detected', { restart: true })
            ]
        }

        if (page === 'advanced') {
            return [
                toggleRow(config, 'low_memory_mode', 'Low Memory Mode', 'Tells YouTube to use low memory mode. Relaunch after toggling', { restart: true }),
                toggleRow(config, 'features_enabled', 'Enable optional features', 'I understand that these features are outside VacuumTube\'s default experience and may change or break', { page: 'features' })
            ]
        }

        if (page === 'sponsorblock') {
            let result = [
                toggleRow(config, 'sponsorblock', 'SponsorBlock', 'Skip sponsor segments using a crowdsourced database')
            ]

            for (let category of SPONSORBLOCK_CATEGORIES) {
                result.push(toggleRow(config, `sponsorblock_skip_${category.name}`, category.title, category.desc))
            }

            return result
        }

        if (page === 'h264ify') {
            let result = [
                toggleRow(config, 'h264ify', 'Enable codec filter (h264ify)', 'Block selected video codecs. May reduce available resolutions. Relaunch after toggling', { restart: true })
            ]

            for (let codec of CODECS) {
                result.push(toggleRow(config, `h264ify_disable_${codec.id}`, 'Disable ' + codec.label, 'Block ' + codec.label + ' streams. Relaunch after toggling', { restart: true }))
            }

            return result
        }

        if (page === 'guide_tabs') {
            let disabled = Array.isArray(config.disabled_tabs) ? config.disabled_tabs : []

            return GUIDE_TABS.map((tab) => {
                let active = !disabled.includes(tab.name)
                let next = active
                    ? disabled.filter((name) => name !== tab.name)
                    : [ ...disabled, tab.name ]

                return {
                    title: tab.label,
                    description: 'Show the ' + tab.label + ' tab in the guide',
                    value: active ? 'On' : 'Off',
                    activate: () => applyConfig('disabled_tabs', next, true),
                    adjust: () => applyConfig('disabled_tabs', next, true)
                }
            })
        }

        if (page === 'features') {
            let result = [
                toggleRow(config, 'features_enabled', 'Enable optional features', 'I understand that these features are outside VacuumTube\'s default experience and may change or break')
            ]

            if (config.features_enabled === true) {
                result.push(
                    toggleRow(config, 'music_mode_feature', 'Music Mode', 'Adds a Music Mode toggle to the video settings menu for audio-only playback'),
                    toggleRow(config, 'remaining_time_feature', 'Show Remaining Time', 'Shows the remaining video runtime instead of the elapsed time. Press R to toggle it'),
                    toggleRow(config, 'ultrawide_feature', 'Ultrawide Support', 'Expands the interface to fill ultrawide displays')
                )
            }

            return result
        }

        if (page === 'time_limit') {
            let minutes = clampMinutes(config.time_limit_minutes, DEFAULT_MINUTES)
            let layout = config.time_limit_layout === 'side' ? 'side' : 'center'

            return [
                toggleRow(config, 'time_limit_enabled', 'Time limit', 'Ask how long to watch and hide videos that do not fit'),
                {
                    title: 'Default time',
                    description: 'Used when the prompt is dismissed. Left and right change it by 5 minutes',
                    value: minutes + ' minutes',
                    activate: () => {},
                    adjust: (direction) => applyConfig('time_limit_minutes', clampMinutes(minutes + direction * 5, minutes))
                },
                toggleRow(config, 'time_limit_show_in_progress', 'Count partly watched videos', 'Count the rest of a partly watched video instead of its full length'),
                toggleRow(config, 'time_limit_limit_rewind', 'Limit rewinding', 'Rewind stops where the rest of the video equals the time left'),
                toggleRow(config, 'time_limit_allow_pausing', 'Allow pausing', 'When off, pausing is blocked if the video outlasts the timer'),
                {
                    title: 'Prompt position',
                    description: 'Where the timer prompt appears',
                    value: layout === 'side' ? 'Side' : 'Center',
                    activate: () => applyConfig('time_limit_layout', layout === 'side' ? 'center' : 'side'),
                    adjust: () => applyConfig('time_limit_layout', layout === 'side' ? 'center' : 'side')
                },
                {
                    title: 'Prompt times',
                    description: 'Choose the preset times shown in the timer prompt',
                    value: formatPresets(normalizePresets(config.time_limit_presets)),
                    activate: () => openPage('presets'),
                    adjust: null
                }
            ]
        }

        if (page === 'presets') {
            let presets = normalizePresets(config.time_limit_presets)
            let values = COMMON_PRESETS.slice()

            for (let value of presets) {
                if (values.indexOf(value) === -1) values.push(value)
            }
            values.sort((a, b) => a - b)

            return values.map((value) => {
                let selected = presets.indexOf(value) !== -1
                let toggle = () => {
                    let next = presets.slice()
                    let position = next.indexOf(value)
                    if (position === -1) next.push(value)
                    else next.splice(position, 1)
                    next.sort((a, b) => a - b)
                    applyConfig('time_limit_presets', next)
                }

                return {
                    title: (selected ? '✓ ' : '') + value + ' minutes',
                    description: selected ? 'Shown in the timer prompt' : 'Not shown',
                    value: selected ? 'On' : 'Off',
                    activate: toggle,
                    adjust: toggle
                }
            })
        }

        return [
            {
                title: 'General',
                description: 'How VacuumTube behaves',
                activate: () => openPage('general'),
                adjust: null
            },
            {
                title: 'Playback',
                description: 'Control what plays and how videos are presented',
                activate: () => openPage('playback'),
                adjust: null
            },
            {
                title: 'Appearance',
                description: 'Change what the interface shows and how it looks',
                activate: () => openPage('appearance'),
                adjust: null
            },
            {
                title: 'Controls & Devices',
                description: 'Input methods and connected devices',
                activate: () => openPage('controls'),
                adjust: null
            },
            {
                title: 'Advanced',
                description: 'Performance tweaks and optional features',
                activate: () => openPage('advanced'),
                adjust: null
            }
        ]
    }

    function pageInfo(page) {
        if (page === 'general') return { title: 'General', subtitle: 'How VacuumTube behaves', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'playback') return { title: 'Playback', subtitle: 'Control what plays and how videos are presented', hint: 'OK: open/change    Left/Right: toggle    Back: return' }
        if (page === 'appearance') return { title: 'Appearance', subtitle: 'Change what the interface shows and how it looks', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'controls') return { title: 'Controls & Devices', subtitle: 'Input methods and connected devices', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'advanced') return { title: 'Advanced', subtitle: 'Performance tweaks and optional features', hint: 'OK: open/change    Left/Right: toggle    Back: return' }
        if (page === 'sponsorblock') return { title: 'SponsorBlock', subtitle: 'Choose which segments to skip', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'h264ify') return { title: 'Filter Video Codecs', subtitle: 'Relaunch after toggling', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'guide_tabs') return { title: 'Guide Tabs', subtitle: 'Relaunch after changing', hint: 'OK: change    Left/Right: adjust    Back: return' }
        if (page === 'features') return {
            title: 'Features',
            subtitle: 'Not part of the default experience',
            intro: 'These optional features extend VacuumTube beyond the standard TV YouTube experience. They rely on internal YouTube behavior and may change or break without notice.',
            hint: 'OK: change    Left/Right: adjust    Back: return'
        }
        if (page === 'time_limit') return { title: 'Time Limit', subtitle: 'Time limit options for VacuumTube TV', hint: 'OK: open/change    Left/Right: adjust    Back: return' }
        if (page === 'presets') return { title: 'Prompt times', subtitle: 'Select the times offered in the timer prompt', hint: 'OK: toggle    Back: return' }
        return { title: 'VacuumTube Settings', subtitle: 'VacuumTube options for Samsung TV', hint: 'OK: open    Back: close' }
    }

    function openPage(page) {
        stack.push({ page, index: 0 })
        render()
    }

    function render() {
        let frame = current()
        let config = getConfig()
        rows = buildRows(frame.page, config)
        frame.index = Math.max(0, Math.min(rows.length - 1, frame.index))

        let info = pageInfo(frame.page)
        titleElement.textContent = info.title
        subtitleElement.textContent = info.subtitle
        if (info.intro) {
            introElement.textContent = info.intro
            introElement.classList.remove('vt-intro-empty')
        } else {
            introElement.textContent = ''
            introElement.classList.add('vt-intro-empty')
        }
        hintElement.textContent = info.hint

        while (listElement.firstChild) listElement.removeChild(listElement.firstChild)

        rows.forEach((row, position) => {
            let node = createElement('div', `vt-row${position === frame.index ? ' vt-focused' : ''}`)

            let top = createElement('div', 'vt-row-top')
            top.appendChild(createElement('div', 'vt-row-title', row.title))
            if (row.value !== undefined) top.appendChild(createElement('div', 'vt-row-value', row.value))
            node.appendChild(top)

            if (row.description) node.appendChild(createElement('div', 'vt-row-desc', row.description))

            node.addEventListener('click', (event) => {
                event.stopPropagation()
                frame.index = position
                render()
                activate()
            })

            listElement.appendChild(node)
        })
    }

    function move(step) {
        let frame = current()
        if (!rows.length) return
        frame.index = (frame.index + step + rows.length) % rows.length
        render()
    }

    function activate() {
        let frame = current()
        let row = rows[frame.index]
        if (!row || !row.activate) return

        row.activate()
        render()
    }

    function adjust(direction) {
        let frame = current()
        let row = rows[frame.index]
        if (!row || !row.adjust) return

        row.adjust(direction)
        render()
    }

    function back() {
        if (stack.length > 1) {
            stack.pop()
            render()
            return
        }

        close()
    }

    function onKeyDown(event) {
        if (!open) return

        event.preventDefault()
        event.stopPropagation()
        if (event.stopImmediatePropagation) event.stopImmediatePropagation()

        let key = TV_KEYS[event.keyCode] || event.key

        if (key === 'ArrowDown') move(1)
        else if (key === 'ArrowUp') move(-1)
        else if (key === 'ArrowLeft') adjust(-1)
        else if (key === 'ArrowRight') adjust(1)
        else if (key === 'Enter' || key === ' ') activate()
        else if (key === 'Escape' || key === 'Backspace') back()
    }

    function onKeyUp(event) {
        if (!open) return

        event.preventDefault()
        event.stopPropagation()
        if (event.stopImmediatePropagation) event.stopImmediatePropagation()
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)

    function openSettings() {
        ensureMounted()

        open = true
        stack = [ { page: 'root', index: 0 } ]
        setHidden(false)
        render()
        report('settings: overlay opened')
    }

    function close() {
        if (!open) return

        open = false
        setHidden(true)
        report('settings: overlay closed')
    }

    function findCustomAction(command) {
        if (!command || typeof command !== 'object') return null
        if (command.customAction) return command.customAction
        if (command.signalAction && command.signalAction.customAction) return command.signalAction.customAction
        if (command.showEngagementPanelEndpoint && command.showEngagementPanelEndpoint.customAction) return command.showEngagementPanelEndpoint.customAction

        if (command.commandExecutorCommand && Array.isArray(command.commandExecutorCommand.commands)) {
            for (let sub of command.commandExecutorCommand.commands) {
                let found = findCustomAction(sub)
                if (found) return found
            }
        }

        return null
    }

    function handleCommand(command) {
        let action = findCustomAction(command)

        if (action && action.action === 'VACUUMTUBE_OPEN_SETTINGS') {
            openSettings()
            return true
        }

        return false
    }

    function installCommandHook() {
        let attempts = 0

        function tryHook() {
            let yttv = window._yttv
            if (!yttv) return false

            for (let key in yttv) {
                try {
                    let instance = yttv[key] && yttv[key].instance
                    if (!instance || typeof instance.resolveCommand !== 'function' || instance.__vtSettingsHooked) continue

                    instance.__vtSettingsHooked = true
                    let original = instance.resolveCommand

                    instance.resolveCommand = function (command) {
                        if (handleCommand(command)) return true
                        return original.apply(this, arguments)
                    }

                    report('settings: command hook installed')
                    return true
                } catch (err) {}
            }

            return false
        }

        if (tryHook()) return

        let timer = setInterval(() => {
            attempts++
            if (tryHook() || attempts > 1200) {
                clearInterval(timer)
                if (attempts > 1200) report('settings: command hook not found')
            }
        }, 250)
    }

    return {
        open: openSettings,
        close,
        isOpen: () => open,
        installCommandHook
    }
}

globalThis.VacuumTubeTVSettings = { create, injectSettingsJson }
})()
