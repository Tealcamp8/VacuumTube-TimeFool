//the samsung tv host. runs inside cobalt's youtube tv page, loaded by the tv shell's local proxy.
//it boots VacuumTube's preload modules through the tv bridge, connects timeFool to them, and
//installs the VacuumTube settings screen.
;(function () {
'use strict'

var SESSION_KEY = 'vt-time-limit-session'

function makeSessionStore() {
    var stores = []

    function probe(storage) {
        try {
            if (!storage) return false
            storage.setItem('__vt_probe', '1')
            var ok = storage.getItem('__vt_probe') === '1'
            storage.removeItem('__vt_probe')
            return ok
        } catch (err) { return false }
    }

    try { if (probe(window.localStorage)) stores.push(window.localStorage) } catch (err) {}
    try { if (probe(window.sessionStorage)) stores.push(window.sessionStorage) } catch (err) {}

    //window.name survives reloads in the same window and starts empty on a new launch
    try {
        window.name = window.name || '{}'
        JSON.parse(window.name)
        stores.push({
            getItem: function (key) {
                try {
                    var data = JSON.parse(window.name || '{}')
                    return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
                } catch (err) { return null }
            },
            setItem: function (key, value) {
                try {
                    var data = JSON.parse(window.name || '{}')
                    data[key] = String(value)
                    window.name = JSON.stringify(data)
                } catch (err) {}
            }
        })
    } catch (err) {}

    return {
        getItem: function (key) {
            for (var i = 0; i < stores.length; i++) {
                var raw = null
                try { raw = stores[i].getItem(key) } catch (err) {}
                if (!raw) continue

                try {
                    var parsed = JSON.parse(raw)
                    if (parsed && parsed.startedAt && Date.now() - parsed.startedAt > 12 * 60 * 60 * 1000) {
                        continue //old session, ignore so a new day starts fresh
                    }
                } catch (err) {}

                return raw
            }
            return null
        },
        setItem: function (key, value) {
            for (var j = 0; j < stores.length; j++) {
                try { stores[j].setItem(key, String(value)) } catch (err) {}
            }
        }
    }
}

var toastTimer = null

function toast(title, text) {
    try {
        if (!document.body) return

        var element = document.getElementById('vt-tv-toast')
        if (!element) {
            element = document.createElement('div')
            element.id = 'vt-tv-toast'
            element.style.cssText = 'position:fixed;top:48px;left:50%;margin-left:-380px;width:760px;box-sizing:border-box;padding:24px 32px;border-radius:16px;background:rgba(0,0,0,0.86);color:#fff;font-family:Roboto,Arial,sans-serif;z-index:2147483646;text-align:center;'
            document.body.appendChild(element)
        }

        while (element.firstChild) element.removeChild(element.firstChild)

        var heading = document.createElement('div')
        heading.textContent = title || ''
        heading.style.cssText = 'font-size:32px;font-weight:700;line-height:1.2;'

        var message = document.createElement('div')
        message.textContent = text || ''
        message.style.cssText = 'font-size:24px;color:#cccccc;margin-top:8px;line-height:1.35;'

        element.appendChild(heading)
        element.appendChild(message)
        element.style.display = 'block'

        if (toastTimer) clearTimeout(toastTimer)
        toastTimer = setTimeout(function () {
            if (element) element.style.display = 'none'
        }, 4000)
    } catch (err) {
        console.error('[vacuumtube-tv] failed to show a toast', err)
    }
}

function leave() {
    try {
        if (window.h5vcc && window.h5vcc.tizentube && typeof window.h5vcc.tizentube.Exit === 'function') {
            window.h5vcc.tizentube.Exit()
            return
        }
    } catch (err) {}

    try {
        if (window.tizen && window.tizen.application && typeof window.tizen.application.getCurrentApplication === 'function') {
            window.tizen.application.getCurrentApplication().exit()
            return
        }
    } catch (err) {}

    try {
        window.close()
    } catch (err) {}

    //if the app is still here, tell the viewer how to close it with the remote
    setTimeout(function () {
        toast('Time is up', 'Press Exit or Home on your remote to close')
    }, 500)
}

function report(message) {
    try { if (typeof window.__vtReport === 'function') window.__vtReport(message) } catch (err) {}
}

function start() {
    var core = globalThis.TimeFoolCore
    var timeFool = globalThis.TimeFoolYT
    var preload = globalThis.VacuumTubeTVPreload

    if (!preload) {
        report('userscript: preload shim did not load')
        console.error('[vacuumtube-tv] preload shim did not load')
        return
    }

    if (!core || !timeFool || typeof timeFool.install !== 'function') {
        report('userscript: timeFool scripts did not load')
        console.error('[vacuumtube-tv] timeFool scripts did not load')
        return
    }

    report('userscript: starting')
    preload.setLeaveHandler(leave)

    try {
        preload.bootstrap()

        var settings = null
        if (globalThis.VacuumTubeTVSettings && typeof globalThis.VacuumTubeTVSettings.create === 'function') {
            settings = globalThis.VacuumTubeTVSettings.create({
                getConfig: function () { return preload.getConfig() },
                setConfig: preload.setConfig,
                report: report,
                toast: toast
            })
            settings.installCommandHook()

            preload.addResponseModifier(function (url, text) {
                if (!text || text.indexOf('settingCategoryCollectionRenderer') === -1) return undefined

                try {
                    var parsed = JSON.parse(text)
                    var before = JSON.stringify(parsed)
                    globalThis.VacuumTubeTVSettings.injectSettingsJson(parsed)
                    var after = JSON.stringify(parsed)
                    return after !== before ? after : undefined
                } catch (err) {
                    return undefined
                }
            })

            report('settings: installed')
        }

        var sessionStore = makeSessionStore()
        var lastSessionLog = ''

        function logSession(text) {
            if (text === lastSessionLog) return
            lastSessionLog = text
            report(text)
        }

        function readSession() {
            try {
                var raw = sessionStore.getItem(SESSION_KEY)
                var parsed = JSON.parse(raw || 'null')
                var valid = core.isValidSession(parsed)
                logSession('host: session ' + (valid ? 'active' : 'none') + ' page=' + location.pathname + location.hash + ' body=' + (document.body ? document.body.className : ''))
                return valid ? parsed : null
            } catch (err) {
                return null
            }
        }

        function writeSession(session) {
            try {
                sessionStore.setItem(SESSION_KEY, JSON.stringify(session))
                report('host: session saved ' + JSON.stringify(session))
            } catch (err) {
                console.error('[vacuumtube-tv] failed to save the session', err)
            }
        }

        function timeLimitConfig() {
            var config = preload.getConfig()
            return {
                enabled: config.time_limit_enabled === true,
                defaultMinutes: config.time_limit_minutes,
                presets: config.time_limit_presets,
                layout: config.time_limit_layout === 'side' ? 'side' : 'center',
                includeProgress: config.time_limit_show_in_progress !== false,
                limitRewind: config.time_limit_limit_rewind !== false,
                allowPausing: config.time_limit_allow_pausing !== false
            }
        }

        try {
            timeFool.install({
                now: function () { return Date.now() },
                getConfig: timeLimitConfig,
                getStrings: function () { return null },
                readSession: readSession,
                writeSession: writeSession,
                onResponse: function (handler) {
                    preload.addResponseModifier(function (url, text) { return handler(url, text) })
                    return function () {}
                },
                toast: toast,
                leave: leave,
                reload: function () {
                    report('host: reload on ' + location.pathname + location.hash)
                    location.reload()
                },
                isSettingsOpen: function () { return settings ? settings.isOpen() : false },
                isTv: true
            })
            report('userscript: timeFool installed')
        } catch (err) {
            report('userscript error: ' + (err && (err.stack || err.message) || err))
            throw err
        }
    } catch (err) {
        report('userscript error: ' + (err && (err.stack || err.message) || err))
        console.error('[vacuumtube-tv] userscript error', err)
        throw err
    } finally {
        try { preload.unblock() } catch (err) {}
    }
}

start()
})()
