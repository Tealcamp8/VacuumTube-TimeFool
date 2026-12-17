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
                        summary: { runs: [ { text: 'Time limit options' } ] },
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
    let page = 'root'
    let index = 0
    let rows = []
    let host = null
    let shadow = null
    let titleElement = null
    let subtitleElement = null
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
        listElement = createElement('div', 'vt-list')
        hintElement = createElement('div', 'vt-hint')

        let panel = createElement('div', 'vt-panel')
        panel.appendChild(titleElement)
        panel.appendChild(subtitleElement)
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

    function buildRows() {
        let config = getConfig()

        if (page === 'presets') {
            let presets = normalizePresets(config.presets)
            let values = COMMON_PRESETS.slice()

            for (let value of presets) {
                if (values.indexOf(value) === -1) values.push(value)
            }
            values.sort((a, b) => a - b)

            return values.map((value) => {
                let selected = presets.indexOf(value) !== -1

                return {
                    title: (selected ? '✓ ' : '') + value + ' minutes',
                    description: selected ? 'Shown in the timer prompt' : 'Not shown',
                    value: selected ? 'On' : 'Off',
                    activate: () => togglePreset(value),
                    adjust: () => togglePreset(value)
                }
            })
        }

        let enabled = config.enabled !== false
        let minutes = clampMinutes(config.defaultMinutes, DEFAULT_MINUTES)
        let includeProgress = config.includeProgress !== false
        let limitRewind = config.limitRewind !== false
        let allowPausing = config.allowPausing !== false
        let layout = config.layout === 'side' ? 'side' : 'center'

        let toggleRow = (title, description, active, key) => ({
            title,
            description,
            value: active ? 'On' : 'Off',
            activate: () => setConfig({ [key]: !active }),
            adjust: () => setConfig({ [key]: !active })
        })

        return [
            toggleRow('Time limit', 'Ask how long to watch and hide videos that do not fit', enabled, 'enabled'),
            {
                title: 'Default time',
                description: 'Used when the prompt is dismissed. Left and right change it by 5 minutes',
                value: minutes + ' minutes',
                activate: () => {},
                adjust: (direction) => setConfig({ defaultMinutes: clampMinutes(minutes + direction * 5, minutes) })
            },
            toggleRow('Count partly watched videos', 'Count the rest of a partly watched video instead of its full length', includeProgress, 'includeProgress'),
            toggleRow('Limit rewinding', 'Rewind stops where the rest of the video equals the time left', limitRewind, 'limitRewind'),
            toggleRow('Allow pausing', 'When off, pausing is blocked if the video outlasts the timer', allowPausing, 'allowPausing'),
            {
                title: 'Prompt position',
                description: 'Where the timer prompt appears',
                value: layout === 'side' ? 'Side' : 'Center',
                activate: () => setConfig({ layout: layout === 'side' ? 'center' : 'side' }),
                adjust: () => setConfig({ layout: layout === 'side' ? 'center' : 'side' })
            },
            {
                title: 'Prompt times',
                description: 'Choose the preset times shown in the timer prompt',
                value: formatPresets(normalizePresets(config.presets)),
                activate: () => {
                    page = 'presets'
                    index = 0
                    render()
                },
                adjust: null
            }
        ]
    }

    function togglePreset(value) {
        let presets = normalizePresets(getConfig().presets)
        let position = presets.indexOf(value)

        if (position === -1) presets.push(value)
        else presets.splice(position, 1)

        presets.sort((a, b) => a - b)
        setConfig({ presets })
    }

    function render() {
        rows = buildRows()
        index = Math.max(0, Math.min(rows.length - 1, index))

        titleElement.textContent = page === 'presets' ? 'Prompt times' : 'VacuumTube Settings'
        subtitleElement.textContent = page === 'presets'
            ? 'Select the times offered in the timer prompt'
            : 'Time limit options for VacuumTube TV'
        hintElement.textContent = page === 'presets'
            ? 'OK: toggle    Back: return'
            : 'OK: change    Left/Right: adjust    Back: close'

        while (listElement.firstChild) listElement.removeChild(listElement.firstChild)

        rows.forEach((row, position) => {
            let node = createElement('div', `vt-row${position === index ? ' vt-focused' : ''}`)

            let top = createElement('div', 'vt-row-top')
            top.appendChild(createElement('div', 'vt-row-title', row.title))
            if (row.value !== undefined) top.appendChild(createElement('div', 'vt-row-value', row.value))
            node.appendChild(top)

            if (row.description) node.appendChild(createElement('div', 'vt-row-desc', row.description))

            node.addEventListener('click', (event) => {
                event.stopPropagation()
                index = position
                render()
                activate()
            })

            listElement.appendChild(node)
        })
    }

    function move(step) {
        if (!rows.length) return
        index = (index + step + rows.length) % rows.length
        render()
    }

    function activate() {
        let row = rows[index]
        if (!row || !row.activate) return

        row.activate()
        render()
    }

    function adjust(direction) {
        let row = rows[index]
        if (!row || !row.adjust) return

        row.adjust(direction)
        render()
    }

    function back() {
        if (page === 'presets') {
            page = 'root'
            index = 0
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
        page = 'root'
        index = 0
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
