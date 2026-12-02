//time limit: asks how long to watch after profile selection, filters out videos that don't fit and
//asks again when a video ends. the rules live in timefool/ so they can be developed and shipped on
//their own (and reused by the browser extension); this file only connects them to VacuumTube.
const { ipcRenderer } = require('electron')
const configManager = require('../config')
const xhrModifiers = require('../util/xhrModifiers')
const localeProvider = require('../util/localeProvider')
const ui = require('../util/ui')
const { createElectronHost } = require('@timefool/host-electron')
const timeFool = require('@timefool/youtube-tv')

function isSettingsOpen() {
    let root = document.getElementById('vt-settings-overlay-root')
    return !!root && !root.classList.contains('vt-settings-hidden')
}

module.exports = () => {
    let strings = {}

    localeProvider.waitUntilAvailable().then(() => {
        strings = localeProvider.getLocale().settings.time_limit || {}
    })

    timeFool.install(createElectronHost({
        configManager,
        xhrModifiers,
        ui,
        ipcRenderer,
        sessionStorage: window.sessionStorage,
        getStrings: () => strings,
        isSettingsOpen
    }))
}
