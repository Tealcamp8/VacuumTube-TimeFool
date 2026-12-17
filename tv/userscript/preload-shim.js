// VacuumTube TV preload runtime.
// Loads VacuumTube's desktop preload modules inside Cobalt's YouTube TV page with small shims
// for the Electron, Node and filesystem pieces they expect.
;(function () {
'use strict'

if (typeof globalThis === 'undefined') window.globalThis = window

// ---- polyfills for Cobalt's Chromium 87 ----
if (typeof AbortSignal !== 'undefined' && !AbortSignal.timeout) {
    AbortSignal.timeout = function (ms) {
        var controller = new AbortController()
        setTimeout(function () {
            try { controller.abort(new Error('The operation was aborted due to timeout')) } catch (err) {
                try { controller.abort() } catch (ignored) {}
            }
        }, ms)
        return controller.signal
    }
}

function randomUuid() {
    try {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID()
        }
    } catch (err) {}

    var bytes = new Uint8Array(16)
    try {
        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
            window.crypto.getRandomValues(bytes)
        } else {
            throw new Error('no crypto')
        }
    } catch (err) {
        for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
    }

    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80

    var hex = []
    for (var j = 0; j < 16; j++) {
        hex.push((bytes[j] + 0x100).toString(16).slice(1))
        if (j === 3 || j === 5 || j === 7 || j === 9) hex.push('-')
    }
    return hex.join('')
}

try {
    if (window.crypto && !window.crypto.randomUUID) {
        Object.defineProperty(window.crypto, 'randomUUID', {
            configurable: true,
            writable: true,
            value: randomUuid
        })
    }
} catch (err) {}

try {
    if (typeof navigator.getGamepads !== 'function') {
        navigator.getGamepads = function () { return [] }
    }
} catch (err) {}

function report(message) {
    try { if (typeof window.__vtReport === 'function') window.__vtReport(message) } catch (err) {}
}

function errorText(err) {
    return String(err && (err.stack || err.message) || err)
}

// ---- virtual filesystem (locale files and CSS are embedded by build.mjs) ----
var virtualFiles = window.__VT_VIRTUAL_FS || {}

var pathShim = {
    sep: '/',
    normalize: function (input) {
        var value = String(input || '').replace(/\\/g, '/')
        var absolute = value.charAt(0) === '/'
        var parts = value.split('/')
        var out = []

        for (var i = 0; i < parts.length; i++) {
            var part = parts[i]
            if (!part || part === '.') continue
            if (part === '..') {
                if (out.length && out[out.length - 1] !== '..') out.pop()
                else if (!absolute) out.push('..')
                continue
            }
            out.push(part)
        }

        return (absolute ? '/' : '') + out.join('/')
    },
    join: function () {
        return pathShim.normalize(Array.prototype.slice.call(arguments).join('/'))
    },
    resolve: function () {
        var value = Array.prototype.slice.call(arguments).join('/')
        return pathShim.normalize(value.charAt(0) === '/' ? value : '/' + value)
    },
    dirname: function (input) {
        var value = pathShim.normalize(input)
        var index = value.lastIndexOf('/')
        if (index <= 0) return '/'
        return value.slice(0, index)
    },
    basename: function (input) {
        var value = pathShim.normalize(input)
        var index = value.lastIndexOf('/')
        return index === -1 ? value : value.slice(index + 1)
    },
    extname: function (input) {
        var base = pathShim.basename(input)
        var index = base.lastIndexOf('.')
        return index <= 0 ? '' : base.slice(index)
    }
}

function listVirtualDirectory(dir) {
    var prefix = pathShim.normalize(dir)
    if (prefix.charAt(prefix.length - 1) !== '/') prefix += '/'
    var names = []
    for (var key in virtualFiles) {
        if (!Object.prototype.hasOwnProperty.call(virtualFiles, key)) continue
        if (key.indexOf(prefix) !== 0) continue
        var rest = key.slice(prefix.length)
        if (rest && rest.indexOf('/') === -1) names.push(rest)
    }
    names.sort()
    return names
}

var fsShim = {
    existsSync: function (file) {
        return Object.prototype.hasOwnProperty.call(virtualFiles, pathShim.normalize(file))
    },
    readFileSync: function (file) {
        var key = pathShim.normalize(file)
        if (!Object.prototype.hasOwnProperty.call(virtualFiles, key)) {
            var err = new Error("ENOENT: no such file or directory, open '" + key + "'")
            err.code = 'ENOENT'
            throw err
        }
        return virtualFiles[key]
    },
    readdirSync: function (dir) {
        return listVirtualDirectory(dir)
    },
    promises: {
        readFile: function (file) {
            return Promise.resolve().then(function () { return fsShim.readFileSync(file) })
        },
        readdir: function (dir) {
            return Promise.resolve().then(function () { return listVirtualDirectory(dir) })
        }
    }
}

function EventEmitter() {
    this._events = {}
}
EventEmitter.prototype.on = function (name, listener) {
    if (!this._events[name]) this._events[name] = []
    this._events[name].push(listener)
    return this
}
EventEmitter.prototype.addListener = EventEmitter.prototype.on
EventEmitter.prototype.removeListener = function (name, listener) {
    var list = this._events[name]
    if (!list) return this
    var index = list.indexOf(listener)
    if (index !== -1) list.splice(index, 1)
    return this
}
EventEmitter.prototype.off = EventEmitter.prototype.removeListener
EventEmitter.prototype.emit = function (name) {
    var args = Array.prototype.slice.call(arguments, 1)
    var list = this._events[name]
    if (!list) return false
    list = list.slice()
    for (var i = 0; i < list.length; i++) {
        try { list[i].apply(this, args) } catch (err) {
            console.error('[vacuumtube-tv] event listener failed', err)
        }
    }
    return true
}

var processShim = {
    platform: 'linux',
    env: {},
    versions: {},
    arch: 'arm64'
}

var osShim = {
    hostname: function () { return 'Samsung TV' },
    platform: function () { return 'linux' },
    release: function () { return '' },
    networkInterfaces: function () { return {} }
}

// ---- VacuumTube config, stored on the TV in localStorage ----
var CONFIG_KEY = 'vacuumtube_tv_config'

var DEFAULTS = {
    volume: 100,
    adblock: true,
    sponsorblock: false,
    sponsorblock_uuid: '',
    sponsorblock_skip_sponsor: true,
    sponsorblock_skip_selfpromo: false,
    sponsorblock_skip_interaction: false,
    sponsorblock_skip_intro: false,
    sponsorblock_skip_outro: false,
    sponsorblock_skip_preview: false,
    sponsorblock_skip_hook: false,
    sponsorblock_skip_filler: false,
    dearrow: false,
    dislikes: false,
    remove_super_resolution: false,
    hide_shorts: false,
    block_continue_watching: false,
    time_limit_enabled: true,
    time_limit_show_in_progress: true,
    time_limit_minutes: 20,
    time_limit_presets: [ 5, 10, 15, 20, 30, 45, 60 ],
    time_limit_layout: 'center',
    time_limit_limit_rewind: true,
    time_limit_allow_pausing: true,
    h264ify: false,
    h264ify_disable_webm: true,
    h264ify_disable_vp8: true,
    h264ify_disable_vp9: true,
    h264ify_disable_av1: true,
    unlock_resolution: false,
    hardware_decoding: true,
    wayland_hdr: false,
    low_memory_mode: false,
    fullscreen: false,
    features_enabled: false,
    music_mode_feature: false,
    music_mode: false,
    ultrawide_feature: false,
    remaining_time_feature: false,
    no_window_decorations: false,
    keep_on_top: false,
    pause_on_blur: false,
    default_guest_mode: false,
    userstyles: false,
    disabled_userstyles: [],
    touch_overlay: true,
    controller_support: true,
    device_discoverability: true,
    auto_update: true,
    screensaver_enabled: false,
    screensaver_timeout: 5,
    screensaver_dim_percentage: 75,
    disabled_tabs: []
}

var OLD_TV_KEYS = {
    enabled: 'time_limit_enabled',
    defaultMinutes: 'time_limit_minutes',
    presets: 'time_limit_presets',
    layout: 'time_limit_layout',
    includeProgress: 'time_limit_show_in_progress',
    limitRewind: 'time_limit_limit_rewind',
    allowPausing: 'time_limit_allow_pausing'
}

function cloneValue(value) {
    if (Array.isArray(value)) return value.slice()
    if (value && typeof value === 'object') return JSON.parse(JSON.stringify(value))
    return value
}

function storageGet(key) {
    try { return window.localStorage.getItem(key) } catch (err) { return null }
}

function storageSet(key, value) {
    try {
        window.localStorage.setItem(key, value)
        return true
    } catch (err) {
        return false
    }
}

var config = {}
for (var defaultKey in DEFAULTS) {
    if (Object.prototype.hasOwnProperty.call(DEFAULTS, defaultKey)) {
        config[defaultKey] = cloneValue(DEFAULTS[defaultKey])
    }
}
if (!config.sponsorblock_uuid) config.sponsorblock_uuid = randomUuid()

var storedConfig = null
try { storedConfig = JSON.parse(storageGet(CONFIG_KEY) || 'null') } catch (err) {}
if (storedConfig && typeof storedConfig === 'object' && !Array.isArray(storedConfig)) {
    for (var oldKey in OLD_TV_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(OLD_TV_KEYS, oldKey)) continue
        var newKey = OLD_TV_KEYS[oldKey]
        if (storedConfig[oldKey] !== undefined && storedConfig[newKey] === undefined) {
            storedConfig[newKey] = storedConfig[oldKey]
        }
        delete storedConfig[oldKey]
    }

    for (var storedKey in storedConfig) {
        if (Object.prototype.hasOwnProperty.call(storedConfig, storedKey)) {
            config[storedKey] = storedConfig[storedKey]
        }
    }

    if (!config.sponsorblock_uuid) config.sponsorblock_uuid = randomUuid()
    storageSet(CONFIG_KEY, JSON.stringify(config))
}

// ---- ipcRenderer shim ----
var ipcListeners = {}
var leaveCallback = null
var userstylesEndpoint = '/__vtuserstyles'

function addIpcListener(channel, listener, once) {
    if (typeof listener !== 'function') return
    if (!ipcListeners[channel]) ipcListeners[channel] = []
    ipcListeners[channel].push({ listener: listener, once: !!once })
}

function removeIpcListener(channel, listener) {
    var list = ipcListeners[channel]
    if (!list) return
    ipcListeners[channel] = list.filter(function (item) { return item.listener !== listener })
}

function emitIpc(channel) {
    var list = ipcListeners[channel]
    if (!list) return
    var args = Array.prototype.slice.call(arguments, 1)
    var event = { sender: null }
    list = list.slice()
    for (var i = 0; i < list.length; i++) {
        var item = list[i]
        if (item.once) removeIpcListener(channel, item.listener)
        try {
            item.listener.apply(null, [ event ].concat(args))
        } catch (err) {
            console.error('[vacuumtube-tv] ipc listener failed: ' + channel, err)
        }
    }
}

function fetchUserstyles() {
    return fetch(userstylesEndpoint + '?t=' + Date.now(), { credentials: 'same-origin' })
        .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status)
            return response.json()
        })
        .then(function (styles) {
            if (!Array.isArray(styles)) return []
            return styles.filter(function (style) {
                return style && typeof style.filename === 'string' && typeof style.css === 'string'
            })
        })
        .catch(function (err) {
            console.warn('[vacuumtube-tv] could not load userstyles', err)
            return []
        })
}

function openExternal(url) {
    try { window.open(url, '_blank') } catch (err) {}
    return Promise.resolve()
}

var ipcRenderer = {
    on: function (channel, listener) { addIpcListener(channel, listener, false); return this },
    once: function (channel, listener) { addIpcListener(channel, listener, true); return this },
    removeListener: function (channel, listener) { removeIpcListener(channel, listener); return this },
    off: function (channel, listener) { removeIpcListener(channel, listener); return this },
    emit: function (channel) {
        emitIpc.apply(null, arguments)
        return this
    },
    send: function () {},
    sendSync: function (channel, value) {
        if (channel === 'can-auto-update') return false
        if (channel === 'get-config') return snapshotConfig()
        if (channel === 'set-config') return setConfig(value || {})
        return null
    },
    invoke: function (channel) {
        var args = Array.prototype.slice.call(arguments, 1)

        try {
            if (channel === 'get-userstyles') return fetchUserstyles()
            if (channel === 'reload') {
                location.reload()
                return Promise.resolve()
            }
            if (channel === 'quit-app') {
                if (typeof leaveCallback === 'function') leaveCallback()
                return Promise.resolve()
            }
            if (channel === 'is-steam') return Promise.resolve(false)
            if (channel === 'request-microphone-permission') return Promise.resolve('granted')
            if (channel === 'get-deeplink') return Promise.resolve(null)
            if (channel === 'set-fullscreen' || channel === 'set-on-top' || channel === 'install-update') return Promise.resolve()
            if (channel === 'open-project-page') return openExternal('https://github.com/Tealcamp8/VacuumTube-TimeFool')
            if (channel === 'open-release-page' || channel === 'open-update-download') return openExternal('https://github.com/Tealcamp8/VacuumTube-TimeFool/releases')
            if (channel === 'open-userstyles-folder') return Promise.resolve()
            if (channel === 'check-for-updates') return Promise.resolve({ status: 'unsupported' })
            if (channel === 'get-about-info') {
                return Promise.resolve({ version: 'TV', platform: 'linux', installation: 'unknown', updateMethod: 'manual' })
            }
        } catch (err) {
            return Promise.reject(err)
        }

        return Promise.resolve(args.length ? args[0] : null)
    }
}

var electronShim = {
    ipcRenderer: ipcRenderer,
    shell: { openExternal: openExternal },
    app: { getVersion: function () { return 'TV' }, getPath: function () { return '/' } }
}

function snapshotConfig() {
    var copy = {}
    for (var key in config) {
        if (Object.prototype.hasOwnProperty.call(config, key)) copy[key] = cloneValue(config[key])
    }
    return copy
}

var configListeners = []

function setConfig(patch) {
    if (!patch || typeof patch !== 'object') return snapshotConfig()

    var changed = []
    for (var key in patch) {
        if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
        config[key] = cloneValue(patch[key])
        changed.push(key)
    }

    if (!config.sponsorblock_uuid) config.sponsorblock_uuid = randomUuid()
    storageSet(CONFIG_KEY, JSON.stringify(config))
    if (changed.length) report('settings: config saved ' + changed.join(','))

    var snapshot = snapshotConfig()
    emitIpc('config-update', snapshot)

    for (var i = 0; i < configListeners.length; i++) {
        try { configListeners[i](snapshot, changed) } catch (err) {}
    }

    return snapshot
}

var configManager = {
    get: function () { return config },
    set: setConfig
}

// ---- module loader ----
var modules = {}

window.__vtDefine = function (id, factory) {
    modules[id] = { id: id, factory: factory, exports: null, loaded: false, loading: false }
}

var builtinModules = {
    electron: electronShim,
    fs: fsShim,
    path: pathShim,
    events: { EventEmitter: EventEmitter },
    os: osShim
}

var moduleAliases = {
    '/src/preload/config.js': function () { return configManager }
}

function resolveModuleId(request, fromId) {
    request = String(request)

    if (request.charAt(0) === '.') {
        var base = pathShim.dirname(fromId)
        var resolved = pathShim.resolve(base + '/' + request)

        if (resolved === '/src/preload/config' || resolved === '/src/preload/config.js') {
            return '/src/preload/config.js'
        }
        if (modules[resolved]) return resolved
        if (modules[resolved + '.js']) return resolved + '.js'
        if (modules[resolved + '/index.js']) return resolved + '/index.js'
        return resolved + (pathShim.extname(resolved) ? '' : '.js')
    }

    return request
}

function loadModule(request, fromId) {
    var id = resolveModuleId(request, fromId || '/index.js')

    if (Object.prototype.hasOwnProperty.call(builtinModules, id)) return builtinModules[id]
    if (Object.prototype.hasOwnProperty.call(moduleAliases, id)) {
        if (!moduleAliases[id].cache) moduleAliases[id].cache = moduleAliases[id]()
        return moduleAliases[id].cache
    }

    var entry = modules[id]
    if (!entry) {
        throw new Error('Cannot find module "' + request + '" from "' + fromId + '"')
    }
    if (entry.loaded) return entry.exports
    if (entry.loading) return entry.exports

    entry.loading = true
    var module = { exports: {} }
    entry.exports = module.exports

    function localRequire(name) {
        return loadModule(name, id)
    }

    try {
        entry.factory(
            localRequire,
            module,
            module.exports,
            pathShim.dirname(id),
            id,
            processShim
        )
    } catch (err) {
        entry.loading = false
        report('preload: failed to load ' + id + ': ' + errorText(err))
        throw err
    }

    entry.exports = module.exports
    entry.loaded = true
    entry.loading = false
    return entry.exports
}

function addResponseModifier(fn) {
    loadModule('/src/preload/util/xhrModifiers.js').addResponseModifier(fn)
}

function addRequestModifier(fn) {
    loadModule('/src/preload/util/xhrModifiers.js').addRequestModifier(fn)
}

function blockXhr() {
    loadModule('/src/preload/util/xhrModifiers.js').block()
}

function unblockXhr() {
    try { loadModule('/src/preload/util/xhrModifiers.js').unblock() } catch (err) {}
}

// gives the YouTube TV page the h5vcc pieces VacuumTube uses for unlock resolution
function installH5vccCompat() {
    try {
        var h5 = window.h5vcc
        if (!h5) {
            h5 = window.h5vcc = {}
        }
        if (!h5.runtime) {
            h5.runtime = {
                initialDeepLink: null,
                onDeepLink: { addListener: function () {} }
            }
        }
        if (!h5.dial) {
            var StubDialServer = function (appName) {
                this.appName = appName
                this.basePath = '/apps/' + appName
            }
            StubDialServer.prototype.onGet = function () {}
            StubDialServer.prototype.onPost = function () {}
            StubDialServer.prototype.onDelete = function () {}
            h5.dial = { DialServer: StubDialServer }
        }
        if (!h5.system) h5.system = {}
        if (!h5.system.__vtResolutionWrapped) {
            var original = h5.system.getVideoContainerSizeOverride
            h5.system.getVideoContainerSizeOverride = function () {
                if (config.unlock_resolution) return '7680x4320'
                if (typeof original === 'function') return original.apply(this, arguments)

                var resolutions = [ '256x144', '426x240', '640x360', '854x480', '1280x720', '1920x1080', '2560x1440', '3840x2160', '7680x4320' ]
                var width = Math.max(window.screen.width, window.screen.height)
                var height = Math.min(window.screen.width, window.screen.height)
                for (var i = 0; i < resolutions.length; i++) {
                    var pair = resolutions[i].split('x')
                    if (width <= Number(pair[0]) && height <= Number(pair[1])) return resolutions[i]
                }
                return window.screen.width + 'x' + window.screen.height
            }
            h5.system.__vtResolutionWrapped = true
        }
    } catch (err) {
        report('preload: h5vcc compat failed: ' + errorText(err))
    }
}

var booted = false
var bootErrors = []

function bootstrap() {
    if (booted) return
    booted = true

    try {
        blockXhr()
    } catch (err) {
        report('preload: xhr hook failed: ' + errorText(err))
        console.error('[vacuumtube-tv] xhr hook failed', err)
    }

    installH5vccCompat()

    var ids = window.__VT_BOOT_MODULES || []
    var loaded = 0

    for (var i = 0; i < ids.length; i++) {
        (function (id) {
            try {
                var init = loadModule(id)
                if (typeof init === 'function') {
                    var result = init()
                    if (result && typeof result.then === 'function') {
                        result.then(null, function (err) {
                            report('preload: module init failed ' + id + ': ' + errorText(err))
                            console.error('[vacuumtube-tv] module init failed: ' + id, err)
                        })
                    }
                }
                loaded++
            } catch (err) {
                bootErrors.push(id + ': ' + errorText(err))
                report('preload: module failed ' + id + ': ' + errorText(err))
                console.error('[vacuumtube-tv] module failed: ' + id, err)
            }
        })(ids[i])
    }

    report('preload: loaded ' + loaded + ' of ' + ids.length + ' modules')
}

// keep Electron-style blur/focus notifications working for the ported modules
try {
    window.addEventListener('blur', function () { emitIpc('blur') })
    window.addEventListener('focus', function () { emitIpc('focus') })
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) emitIpc('blur')
        else emitIpc('focus')
    }, true)
} catch (err) {}

function setLeaveHandler(fn) {
    leaveCallback = fn
}

window.VacuumTubeTVPreload = {
    bootstrap: bootstrap,
    block: blockXhr,
    unblock: unblockXhr,
    addResponseModifier: addResponseModifier,
    addRequestModifier: addRequestModifier,
    getConfig: function () { return config },
    snapshotConfig: snapshotConfig,
    setConfig: setConfig,
    onConfigChange: function (fn) { if (typeof fn === 'function') configListeners.push(fn) },
    loadModule: function (id) { return loadModule(id, '/index.js') },
    getLoadedModules: function () {
        var ids = []
        for (var key in modules) {
            if (Object.prototype.hasOwnProperty.call(modules, key) && modules[key].loaded) ids.push(key)
        }
        return ids
    },
    getBootErrors: function () { return bootErrors.slice() },
    installH5vccCompat: installH5vccCompat,
    setLeaveHandler: setLeaveHandler,
    ipcRenderer: ipcRenderer,
    defaults: DEFAULTS
}
})()
