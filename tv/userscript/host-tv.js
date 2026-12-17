//the samsung tv host for timeFool. runs inside cobalt's youtube tv page, loaded by the tv shell's
//local proxy. it supplies the browser pieces the youtube-tv package expects: config, session
//storage, the xhr response hook, toasts and how to leave the app.
;(function () {
'use strict'

var SESSION_KEY = 'vt-time-limit-session'
var CONFIG_KEY = 'vacuumtube_tv_config'

var DEFAULTS = {
    enabled: true,
    defaultMinutes: 20,
    presets: [ 5, 10, 15, 20, 30, 45, 60 ],
    layout: 'center',
    includeProgress: true,
    limitRewind: true,
    allowPausing: true
}

var responseModifiers = []

//overrides xmlhttprequest so timeFool can filter youtube's feed responses before the page reads them
function installXhrHook() {
    var Original = window.XMLHttpRequest
    if (!Original || !Original.prototype) return

    var textDescriptor = Object.getOwnPropertyDescriptor(Original.prototype, 'responseText')
    if (!textDescriptor || !textDescriptor.get) return

    var nativeText = textDescriptor.get
    var responseDescriptor = Object.getOwnPropertyDescriptor(Original.prototype, 'response')
    var nativeResponse = responseDescriptor && responseDescriptor.get
    var events = [ 'readystatechange', 'load', 'loadend' ]

    function WrappedXMLHttpRequest() {
        var xhr = new Original()
        var originalOpen = xhr.open
        var originalSend = xhr.send
        var originalAdd = xhr.addEventListener
        var originalRemove = xhr.removeEventListener

        var url = null
        var modification = null
        var modifiedText = null
        var request = 0

        function modifyResponse() {
            if (modification) return modification

            var current = request
            modification = Promise.resolve().then(function () {
                if (xhr.responseType !== '' && xhr.responseType !== 'text') return
                if (xhr.status === 0) return

                var text = nativeText.call(xhr)

                return responseModifiers.reduce(function (chain, modifier) {
                    return chain.then(function (value) {
                        return Promise.resolve().then(function () {
                            return modifier(url, value)
                        }).then(function (modified) {
                            return modified === undefined ? value : modified
                        }, function (err) {
                            console.error('[vacuumtube-tv] response modifier failed', err)
                            return value
                        })
                    })
                }, Promise.resolve(text)).then(function (finalText) {
                    if (current === request) modifiedText = finalText
                })
            })

            return modification
        }

        function callListener(listener, target, event) {
            if (typeof listener === 'function') listener.call(target, event)
            else if (listener && typeof listener.handleEvent === 'function') listener.handleEvent(event)
        }

        function wrapperFor(listener) {
            return function (event) {
                if (xhr.readyState === 4) {
                    var current = request
                    return modifyResponse().then(function () {
                        if (current !== request) return
                        callListener(listener, xhr, event)
                    })
                }

                callListener(listener, xhr, event)
            }
        }

        var wrappers = {}
        events.forEach(function (type) { wrappers[type] = [] })

        xhr.addEventListener = function (type, listener, options) {
            if (events.indexOf(type) !== -1 && listener) {
                var list = wrappers[type]
                for (var i = 0; i < list.length; i++) {
                    if (list[i].original === listener) return originalAdd.call(this, type, list[i].wrapped, options)
                }
                var wrapped = wrapperFor(listener)
                list.push({ original: listener, wrapped: wrapped })
                return originalAdd.call(this, type, wrapped, options)
            }
            return originalAdd.apply(this, arguments)
        }

        xhr.removeEventListener = function (type, listener, options) {
            if (events.indexOf(type) !== -1 && listener) {
                var list = wrappers[type]
                for (var i = 0; i < list.length; i++) {
                    if (list[i].original === listener) return originalRemove.call(this, type, list[i].wrapped, options)
                }
            }
            return originalRemove.apply(this, arguments)
        }

        events.forEach(function (type) {
            var handler = null
            var wrapper = null

            Object.defineProperty(xhr, 'on' + type, {
                configurable: true,
                get: function () { return handler },
                set: function (value) {
                    if (wrapper) originalRemove.call(xhr, type, wrapper)
                    handler = typeof value === 'function' ? value : null
                    wrapper = handler ? wrapperFor(handler) : null
                    if (wrapper) originalAdd.call(xhr, type, wrapper)
                }
            })
        })

        Object.defineProperty(xhr, 'responseText', {
            configurable: true,
            get: function () {
                return modifiedText !== null ? modifiedText : nativeText.call(xhr)
            }
        })

        if (nativeResponse) {
            Object.defineProperty(xhr, 'response', {
                configurable: true,
                get: function () {
                    if (modifiedText !== null && (xhr.responseType === '' || xhr.responseType === 'text')) return modifiedText
                    return nativeResponse.call(xhr)
                }
            })
        }

        xhr.open = function (method, requestUrl) {
            url = String(requestUrl)
            modification = null
            modifiedText = null
            request++
            return originalOpen.apply(this, arguments)
        }

        xhr.send = function (body) {
            return originalSend.call(this, body)
        }

        return xhr
    }

    WrappedXMLHttpRequest.prototype = Original.prototype
    ;[ 'UNSENT', 'OPENED', 'HEADERS_RECEIVED', 'LOADING', 'DONE' ].forEach(function (name) {
        WrappedXMLHttpRequest[name] = Original[name]
    })

    window.XMLHttpRequest = WrappedXMLHttpRequest
}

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

var configCache = null

function loadConfig() {
    if (configCache) return configCache

    var config = {}
    for (var key in DEFAULTS) {
        if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) config[key] = DEFAULTS[key]
    }

    try {
        var stored = JSON.parse(window.localStorage.getItem(CONFIG_KEY) || 'null')
        if (stored && typeof stored === 'object') {
            for (var name in stored) {
                if (Object.prototype.hasOwnProperty.call(stored, name)) config[name] = stored[name]
            }
        }
    } catch (err) {}

    configCache = config
    return config
}

function readConfig() {
    var current = loadConfig()
    var copy = {}
    for (var key in current) {
        if (Object.prototype.hasOwnProperty.call(current, key)) copy[key] = current[key]
    }
    return copy
}

function writeConfig(patch) {
    var current = loadConfig()

    for (var key in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) current[key] = patch[key]
    }

    try {
        window.localStorage.setItem(CONFIG_KEY, JSON.stringify(current))
        report('settings: config saved ' + JSON.stringify(current))
    } catch (err) {
        report('settings: config save failed ' + (err && err.message || err))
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

    if (!core || !timeFool || typeof timeFool.install !== 'function') {
        report('userscript: timeFool scripts did not load')
        console.error('[vacuumtube-tv] timeFool scripts did not load')
        return
    }

    report('userscript: starting timeFool')
    installXhrHook()

    var settings = null
    try {
        if (globalThis.VacuumTubeTVSettings && typeof globalThis.VacuumTubeTVSettings.create === 'function') {
            settings = globalThis.VacuumTubeTVSettings.create({
                getConfig: readConfig,
                setConfig: writeConfig,
                report: report
            })
            settings.installCommandHook()

            responseModifiers.push(function (url, text) {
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
    } catch (err) {
        report('settings error: ' + (err && (err.stack || err.message) || err))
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

    try {
        timeFool.install({
            now: function () { return Date.now() },
            getConfig: readConfig,
            getStrings: function () { return null },
            readSession: readSession,
            writeSession: writeSession,
            onResponse: function (handler) {
                responseModifiers.push(function (url, text) { return handler(url, text) })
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
}

start()
})()
