//the electron side of timeFool. VacuumTube passes in its own config manager, xhr modifier, toast
//helper and ipc, so this package never imports electron or VacuumTube code.
;(function (exports) {
'use strict'

const SESSION_KEY = 'vt-time-limit-session'

function loadCore() {
    try {
        return require('@timefool/core')
    } catch {
        return require('../core/index.js') //if the package was vendored without node_modules
    }
}

function createElectronHost(options = {}) {
    let core = loadCore()
    let { configManager, xhrModifiers, ui, ipcRenderer, getStrings, isSettingsOpen } = options
    let storage = options.sessionStorage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
    let key = options.sessionKey || SESSION_KEY

    function readSession() {
        try {
            let parsed = JSON.parse(storage?.getItem(key) || 'null')
            return core.isValidSession(parsed) ? parsed : null
        } catch {
            return null
        }
    }

    function writeSession(session) {
        try {
            storage?.setItem(key, JSON.stringify(session))
        } catch (err) {
            console.error('[timeFool] Failed to save the session', err)
        }
    }

    return {
        now: () => Date.now(),
        getConfig() {
            let config = configManager.get()

            return {
                enabled: config.time_limit_enabled === true,
                defaultMinutes: config.time_limit_minutes,
                presets: config.time_limit_presets,
                layout: core.normalizeLayout(config.time_limit_layout),
                includeProgress: config.time_limit_show_in_progress !== false,
                limitRewind: config.time_limit_limit_rewind !== false,
                allowPausing: config.time_limit_allow_pausing !== false
            }
        },
        getStrings: () => (getStrings ? getStrings() : null),
        readSession,
        writeSession,
        onResponse(handler) {
            xhrModifiers.addResponseModifier((url, text) => handler(url, text))
            return () => {}
        },
        toast(title, text) {
            try {
                ui.toast(title, text)
            } catch (err) {
                console.error('[timeFool] Failed to show a toast', err)
            }
        },
        leave: () => ipcRenderer.invoke('quit-app'),
        reload: () => location.reload(),
        isSettingsOpen: () => (isSettingsOpen ? isSettingsOpen() : false)
    }
}

Object.assign(exports, { createElectronHost, SESSION_KEY })
})(typeof module !== 'undefined' && module.exports ? module.exports : (globalThis.TimeFoolHostElectron = {}))
