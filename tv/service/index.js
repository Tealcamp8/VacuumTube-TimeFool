// VacuumTube TV service for Samsung Tizen TVs.
// It prepares a private copy of the stock Cobalt content folder with our proxy CA installed,
// then runs a local proxy that injects the VacuumTube userscript into YouTube TV.
// Written in ES5 style so it also runs on older Tizen Node runtimes.
'use strict';

var fs = require('fs');
var net = require('net');
var tls = require('tls');
var http = require('http');
var url = require('url');
var crypto = require('crypto');

var CA_CERT = __CA_CERT__;
var CA_KEY = __CA_KEY__;
var LEAF_KEY = __LEAF_KEY__;
var LEAF_SPKI = __LEAF_SPKI__;
var CA_NAME = 'VacuumTube TV Proxy CA';
var CA_HASH_SHA1 = __CA_HASH_SHA1__;
var CA_HASH_MD5 = __CA_HASH_MD5__;
var BUNDLED_USERSCRIPT = __BUNDLED_USERSCRIPT__;
var VERSION = __VERSION__;
var LABEL = __LABEL__;

var SHARE_DIR = process.env.VT_TV_SHARE_DIR || '/home/owner/share';
var CONTENT_DST = SHARE_DIR + '/vacuumtube-tv-content';
var USERSCRIPT_CACHE = SHARE_DIR + '/vacuumtube-tv-user.js';
var USERSTYLES_DIR = SHARE_DIR + '/vacuumtube-tv-userstyles';
var LOG_FILE = SHARE_DIR + '/vacuumtube-tv.log';
var COBALT_SOURCES = [];
if (process.env.VT_TV_COBALT_SRC) COBALT_SOURCES.push(process.env.VT_TV_COBALT_SRC);
COBALT_SOURCES.push('/usr/apps/com.samsung.tv.cobalt/content/app/cobalt/content');
COBALT_SOURCES.push('/usr/apps/com.samsung.tv.cobalt/content/data');
var PROXY_PORT = parseInt(process.env.VT_TV_PROXY_PORT || '8101', 10);
var USERSCRIPT_URL = process.env.VT_TV_USERSCRIPT_URL || 'https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-TV.user.js';
var USERSCRIPT_PATH = '/vacuumtube-tv.user.js';
var REFRESH_INTERVAL_MS = 5 * 60 * 1000;
var LOG_MAX_BYTES = 256 * 1024;
var STARTED_AT = Date.now();

var cobaltReady = false;
var userscriptText = BUNDLED_USERSCRIPT;
var userscriptSource = 'bundled';
var lastUserscriptAttempt = 0;
var lastUserscriptUpdate = 0;
var seenTunnels = {};

function toBuffer(value, encoding) {
    if (typeof Buffer.from === 'function') return Buffer.from(value, encoding || 'utf8');
    return new Buffer(value, encoding || 'utf8');
}

// Minimal DER builders for creating a fresh server certificate on the TV.
function derLength(length) {
    if (length < 0x80) return toBuffer([ length ], 'binary');
    var bytes = [];
    while (length > 0) {
        bytes.unshift(length & 0xff);
        length >>= 8;
    }
    return toBuffer([ 0x80 | bytes.length ].concat(bytes), 'binary');
}

function derEncode(tag, content) {
    return Buffer.concat([ toBuffer([ tag ], 'binary'), derLength(content.length), content ]);
}

function derSequence(items) {
    return derEncode(0x30, Buffer.concat(items));
}

function derSet(items) {
    return derEncode(0x31, Buffer.concat(items));
}

function derOid(bytes) {
    return derEncode(0x06, toBuffer(bytes, 'binary'));
}

function derUtf8(text) {
    return derEncode(0x0c, toBuffer(text, 'utf8'));
}

function derInteger(bytes) {
    if (bytes[0] & 0x80) bytes = Buffer.concat([ toBuffer([ 0 ], 'binary'), bytes ]);
    return derEncode(0x02, bytes);
}

function pad2(value) {
    var text = String(value);
    return text.length < 2 ? '0' + text : text;
}

function derTime(date) {
    var year = date.getUTCFullYear();
    var body = pad2(date.getUTCMonth() + 1) + pad2(date.getUTCDate()) + pad2(date.getUTCHours()) + pad2(date.getUTCMinutes()) + pad2(date.getUTCSeconds()) + 'Z';
    if (year >= 1950 && year <= 2049) return derEncode(0x17, toBuffer(pad2(year % 100) + body, 'latin1'));
    var full = String(year);
    while (full.length < 4) full = '0' + full;
    return derEncode(0x18, toBuffer(full + body, 'latin1'));
}

function nameDer(commonName) {
    return derSequence([ derSet([ derSequence([ derOid('\x55\x04\x03'), derUtf8(commonName) ]) ]) ]);
}

function extension(oidBytes, critical, value) {
    var parts = [ derOid(oidBytes) ];
    if (critical) parts.push(derEncode(0x01, toBuffer([ 0xff ], 'binary')));
    parts.push(derEncode(0x04, value));
    return derSequence(parts);
}

// Cobalt rejects server certificates whose validity is longer than 398 days because it treats
// every certificate in its store as a public root. Build a fresh 397-day certificate for the
// TV's current clock so a wrong clock at cold boot and a synced clock later both work.
var leafCertCache = { pem: null, notBefore: 0, notAfter: 0 };

function makeLeafCert(now) {
    var notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    var notAfter = new Date(notBefore.getTime() + 396 * 24 * 60 * 60 * 1000);
    var serial = crypto.randomBytes(8);
    serial[0] = serial[0] & 0x7f;
    if (serial[0] === 0) serial[0] = 1;

    var algId = derSequence([
        derOid('\x2a\x86\x48\x86\xf7\x0d\x01\x01\x0b'),
        derEncode(0x05, toBuffer('', 'binary'))
    ]);
    var basicConstraints = extension('\x55\x1d\x13', true, derSequence([]));
    var keyUsage = extension('\x55\x1d\x0f', true, derEncode(0x03, toBuffer('\x05\xa0', 'binary')));
    var extKeyUsage = extension('\x55\x1d\x25', false, derSequence([
        derOid('\x2b\x06\x01\x05\x05\x07\x03\x01')
    ]));
    var subjectAltName = extension('\x55\x1d\x11', false, derSequence([
        derEncode(0x82, toBuffer('youtube.com', 'latin1')),
        derEncode(0x82, toBuffer('*.youtube.com', 'latin1')),
        derEncode(0x82, toBuffer('www.youtube.com', 'latin1'))
    ]));

    var tbs = derSequence([
        derEncode(0xa0, derInteger(toBuffer([ 2 ], 'binary'))),
        derInteger(serial),
        algId,
        nameDer(CA_NAME),
        derSequence([ derTime(notBefore), derTime(notAfter) ]),
        nameDer('youtube.com'),
        toBuffer(LEAF_SPKI, 'base64'),
        derEncode(0xa3, derSequence([ basicConstraints, keyUsage, extKeyUsage, subjectAltName ]))
    ]);

    var signer = crypto.createSign('RSA-SHA256');
    signer.update(tbs);
    var signature = signer.sign(CA_KEY);
    var certDer = derSequence([
        tbs,
        algId,
        derEncode(0x03, Buffer.concat([ toBuffer([ 0 ], 'binary'), signature ]))
    ]);
    var b64 = certDer.toString('base64').replace(/(.{64})/g, '$1\n');

    return {
        pem: '-----BEGIN CERTIFICATE-----\n' + b64 + '\n-----END CERTIFICATE-----\n',
        notBefore: notBefore.getTime(),
        notAfter: notAfter.getTime()
    };
}

function getLeafCert() {
    var now = Date.now();
    if (leafCertCache.pem && now >= leafCertCache.notBefore + 60000 && now <= leafCertCache.notAfter - 60000) {
        return leafCertCache.pem;
    }

    var made = makeLeafCert(new Date(now));
    leafCertCache.pem = made.pem + CA_CERT;
    leafCertCache.notBefore = made.notBefore;
    leafCertCache.notAfter = made.notAfter;
    log('generated leaf certificate (valid ' + new Date(made.notBefore).toISOString() + ' to ' + new Date(made.notAfter).toISOString() + ')');
    return leafCertCache.pem;
}

function endsWith(value, suffix) {
    return value.length >= suffix.length && value.slice(value.length - suffix.length) === suffix;
}

function rotateLog() {
    try {
        if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX_BYTES) {
            fs.renameSync(LOG_FILE, LOG_FILE + '.old');
        }
    } catch (err) {}
}

function log(message) {
    try {
        fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + message + '\n');
    } catch (err) {}
}

function logOnce(key, message) {
    if (seenTunnels[key]) return;
    seenTunnels[key] = true;
    log(message);
}

function shortPath(value) {
    var text = String(value || '');
    if (text.length > 120) text = text.slice(0, 117) + '...';
    return text;
}

function mkdirp(dir) {
    if (fs.existsSync(dir)) return;
    var parent = dir.replace(/\/+$/, '').split('/').slice(0, -1).join('/');
    if (parent && parent !== dir) mkdirp(parent);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
}

function copyRecursiveSync(src, dest) {
    var stats = fs.statSync(src);
    if (stats.isDirectory()) {
        if (!fs.existsSync(dest)) fs.mkdirSync(dest);
        var children = fs.readdirSync(src);
        for (var i = 0; i < children.length; i++) {
            copyRecursiveSync(src + '/' + children[i], dest + '/' + children[i]);
        }
    } else {
        fs.writeFileSync(dest, fs.readFileSync(src));
    }
}

function copyCobaltContent() {
    if (fs.existsSync(CONTENT_DST)) return true;

    var source = null;
    for (var i = 0; i < COBALT_SOURCES.length; i++) {
        if (fs.existsSync(COBALT_SOURCES[i])) {
            source = COBALT_SOURCES[i];
            break;
        }
    }
    if (!source) return false;

    try {
        copyRecursiveSync(source, CONTENT_DST);
        return true;
    } catch (err) {
        log('copy cobalt content failed: ' + (err && err.stack || err));
        return false;
    }
}

function installCaCert() {
    try {
        var certsDir = CONTENT_DST + '/ssl/certs';
        mkdirp(certsDir);
        fs.writeFileSync(certsDir + '/' + CA_HASH_SHA1 + '.0', CA_CERT);
        fs.writeFileSync(certsDir + '/' + CA_HASH_MD5 + '.0', CA_CERT);
        return true;
    } catch (err) {
        log('install ca cert failed: ' + (err && err.stack || err));
        return false;
    }
}

function setupCobalt() {
    if (!copyCobaltContent()) return false;
    return installCaCert();
}

function indexOfCrlf(buf, start) {
    for (var i = start; i < buf.length - 1; i++) {
        if (buf[i] === 13 && buf[i + 1] === 10) return i;
    }
    return -1;
}

function indexOfHeaderEnd(buf) {
    for (var i = 0; i < buf.length - 3; i++) {
        if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
    }
    return -1;
}

function decodeChunked(body) {
    var chunks = [];
    var offset = 0;
    while (offset < body.length) {
        var lineEnd = indexOfCrlf(body, offset);
        if (lineEnd === -1) break;

        var sizeLine = body.slice(offset, lineEnd).toString('latin1');
        var semi = sizeLine.indexOf(';');
        if (semi !== -1) sizeLine = sizeLine.slice(0, semi);

        var size = parseInt(sizeLine.trim(), 16);
        if (!isFinite(size) || size <= 0) break;

        var start = lineEnd + 2;
        var end = start + size;
        if (end > body.length) break;

        chunks.push(body.slice(start, end));
        offset = end + 2;
    }
    return Buffer.concat(chunks);
}

function parseResponse(raw) {
    var headerEnd = indexOfHeaderEnd(raw);
    if (headerEnd === -1) throw new Error('malformed upstream response');

    var head = raw.slice(0, headerEnd).toString('latin1');
    var lines = head.split('\r\n');
    var statusLine = lines.shift() || '';
    var match = /^HTTP\/\d\.\d\s+(\d+)/.exec(statusLine);
    if (!match) throw new Error('malformed status line: ' + statusLine);

    var statusCode = parseInt(match[1], 10);
    var headers = {};

    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        var colon = line.indexOf(':');
        if (colon === -1) continue;

        var name = line.slice(0, colon).trim().toLowerCase();
        var value = line.slice(colon + 1).trim();

        if (name === 'set-cookie') {
            if (!headers[name]) headers[name] = [];
            headers[name].push(value);
        } else if (headers[name] !== undefined) {
            headers[name] = headers[name] + ', ' + value;
        } else {
            headers[name] = value;
        }
    }

    var body = raw.slice(headerEnd + 4);
    var transferEncoding = String(headers['transfer-encoding'] || '').toLowerCase();

    if (transferEncoding.indexOf('chunked') !== -1) {
        body = decodeChunked(body);
    } else if (headers['content-length'] !== undefined) {
        var length = parseInt(headers['content-length'], 10);
        if (isFinite(length) && length >= 0 && length < body.length) body = body.slice(0, length);
    }

    return { statusCode: statusCode, headers: headers, body: body };
}

function copyRequestHeaders(source) {
    var out = {};
    var skip = {
        host: true,
        connection: true,
        'accept-encoding': true,
        'content-length': true,
        'transfer-encoding': true,
        'proxy-connection': true,
        'keep-alive': true
    };

    for (var key in source) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
        var lower = key.toLowerCase();
        if (skip[lower]) continue;
        out[lower] = source[key];
    }

    return out;
}

// Minimal HTTPS client over tls.connect. Tizen's older Node runtimes have a broken https module,
// and this keeps the proxy working on every Tizen 6+ firmware.
function httpsRequest(options, callback) {
    var hostname = options.hostname;
    var port = options.port || 443;
    var timeout = options.timeout || 20000;
    var finished = false;
    var chunks = [];
    var total = 0;
    var tcp = null;
    var tlsSocket = null;
    var timer = null;

    function finish(err, res) {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        try { if (tlsSocket) tlsSocket.destroy(); } catch (e) {}
        try { if (tcp) tcp.destroy(); } catch (e) {}
        callback(err, res);
    }

    timer = setTimeout(function () {
        finish(new Error('upstream timeout'));
    }, timeout);

    tcp = net.connect(port, hostname);
    tcp.on('error', function (err) { finish(err); });

    tcp.on('connect', function () {
        tlsSocket = tls.connect({
            socket: tcp,
            servername: hostname,
            rejectUnauthorized: true
        }, function () {
            var headers = copyRequestHeaders(options.headers || {});
            headers['host'] = options.hostHeader || hostname;
            headers['connection'] = 'close';
            headers['accept-encoding'] = 'identity';
            if (options.body && options.body.length) {
                headers['content-length'] = String(options.body.length);
            }

            var lines = [];
            lines.push(String(options.method || 'GET').toUpperCase() + ' ' + (options.path || '/') + ' HTTP/1.1');
            for (var name in headers) {
                if (!Object.prototype.hasOwnProperty.call(headers, name)) continue;
                var value = headers[name];
                if (value === undefined || value === null) continue;
                if (Array.isArray(value)) {
                    for (var i = 0; i < value.length; i++) lines.push(name + ': ' + value[i]);
                } else {
                    lines.push(name + ': ' + value);
                }
            }

            tlsSocket.write(toBuffer(lines.join('\r\n') + '\r\n\r\n', 'latin1'));
            if (options.body && options.body.length) tlsSocket.write(options.body);
        });

        tlsSocket.on('error', function (err) { finish(err); });
        tlsSocket.on('data', function (chunk) {
            chunks.push(chunk);
            total += chunk.length;
            if (total > 32 * 1024 * 1024) finish(new Error('upstream response too large'));
        });
        tlsSocket.on('end', function () {
            try {
                finish(null, parseResponse(Buffer.concat(chunks)));
            } catch (err) {
                finish(err);
            }
        });
        tlsSocket.on('close', function () {
            if (finished) return;
            try {
                var raw = Buffer.concat(chunks);
                if (raw.length) {
                    finish(null, parseResponse(raw));
                    return;
                }
            } catch (err) {}
            finish(new Error('upstream closed without a response'));
        });
    });
}

function httpsFetch(fetchUrl, callback, redirects) {
    redirects = redirects || 0;

    var parsed;
    try {
        parsed = url.parse(fetchUrl);
    } catch (err) {
        callback(err);
        return;
    }

    if (!parsed.hostname) {
        callback(new Error('bad url: ' + fetchUrl));
        return;
    }

    httpsRequest({
        hostname: parsed.hostname,
        port: parsed.port || 443,
        method: 'GET',
        path: (parsed.pathname || '/') + (parsed.search || ''),
        headers: {
            'user-agent': 'VacuumTube-TV/' + VERSION,
            'accept': '*/*'
        },
        hostHeader: parsed.host
    }, function (err, res) {
        if (err) {
            callback(err);
            return;
        }

        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
            httpsFetch(url.resolve(fetchUrl, res.headers.location), callback, redirects + 1);
            return;
        }

        callback(null, res);
    });
}

function loadCachedUserscript() {
    try {
        if (!fs.existsSync(USERSCRIPT_CACHE)) return;
        var cached = fs.readFileSync(USERSCRIPT_CACHE, 'utf8');
        if (cached && cached.indexOf('TimeFoolYT') !== -1) {
            userscriptText = cached;
            userscriptSource = 'cache';
        }
    } catch (err) {}
}

function refreshUserscript() {
    var now = Date.now();
    if (now - lastUserscriptAttempt < REFRESH_INTERVAL_MS) return;
    lastUserscriptAttempt = now;

    httpsFetch(USERSCRIPT_URL, function (err, res) {
        if (err) {
            log('userscript fetch failed: ' + (err && err.message || err));
            return;
        }
        if (res.statusCode !== 200) {
            log('userscript fetch status ' + res.statusCode);
            return;
        }

        var text = res.body.toString('utf8');
        if (!text || text.indexOf('TimeFoolYT') === -1) {
            log('userscript fetch returned unexpected content');
            return;
        }

        userscriptText = text;
        userscriptSource = 'github';
        lastUserscriptUpdate = Date.now();
        try { fs.writeFileSync(USERSCRIPT_CACHE, text); } catch (err) {}
        log('userscript updated from release (' + text.length + ' bytes)');
    });
}

function buildCsp() {
    return [
        "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
        "script-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
        "style-src * data: blob: 'unsafe-inline'",
        "img-src * data: blob:",
        "media-src * data: blob:",
        "connect-src * data: blob:",
        "font-src * data:"
    ].join('; ');
}

function injectUserscript(html) {
    // reports page errors back to the proxy log so failures on Cobalt are visible from a PC
    var hook = '<script>(function(){function r(m){try{new Image().src="/__vtclientlog?m="+encodeURIComponent(String(m).slice(0,400))}catch(e){}}window.__vtReport=r;window.addEventListener("error",function(e){if(e&&e.target&&e.target!==window&&e.target.tagName)return;r((e&&e.message||"error")+" @"+(e&&e.filename||"")+":"+(e&&e.lineno||0))},true);window.addEventListener("unhandledrejection",function(e){r("rejection: "+((e&&e.reason&&(e.reason.stack||e.reason.message))||(e&&e.reason)))});r("page ready")})();</script>';
    var tag = hook + '<script src="' + USERSCRIPT_PATH + '?ver=' + Date.now() + '"></script>';

    if (/<head\b[^>]*>/i.test(html)) {
        return html.replace(/<head\b[^>]*>/i, function (match) {
            return match + tag;
        });
    }

    return tag + html;
}

function readUserstyles() {
    var styles = [];
    try {
        if (!fs.existsSync(USERSTYLES_DIR)) {
            mkdirp(USERSTYLES_DIR);
            return styles;
        }
        var names = fs.readdirSync(USERSTYLES_DIR);
        for (var i = 0; i < names.length; i++) {
            var name = names[i];
            if (!endsWith(name.toLowerCase(), '.css')) continue;
            try {
                styles.push({
                    filename: name,
                    css: fs.readFileSync(USERSTYLES_DIR + '/' + name, 'utf8')
                });
            } catch (err) {}
        }
    } catch (err) {
        log('userstyles read failed: ' + (err && err.message || err));
    }
    return styles;
}

function handleMitmRequest(request, response) {
    var started = Date.now();
    var hostHeader = request.headers.host || 'www.youtube.com';
    var hostname = hostHeader.split(':')[0];
    var requestPath = request.url || '/';

    if (requestPath.split('?')[0] === '/__vtuserstyles') {
        var stylesBody = toBuffer(JSON.stringify(readUserstyles()), 'utf8');
        response.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': stylesBody.length,
            'Cache-Control': 'no-store',
            'Connection': 'close'
        });
        response.end(stylesBody);
        return;
    }

    if (requestPath.split('?')[0] === '/__vtclientlog') {
        var parsedLog = url.parse(requestPath, true);
        log('CLIENT ' + shortPath(String((parsedLog.query && parsedLog.query.m) || '')));
        response.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Connection': 'close' });
        response.end();
        return;
    }

    if (requestPath.split('?')[0] === USERSCRIPT_PATH) {
        var script = toBuffer(userscriptText, 'utf8');
        response.writeHead(200, {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Content-Length': script.length,
            'Cache-Control': 'no-store',
            'Connection': 'close'
        });
        response.end(script);
        log('MITM GET ' + hostname + USERSCRIPT_PATH + ' -> 200 (' + script.length + ' bytes, ' + userscriptSource + ')');
        return;
    }

    var bodyChunks = [];
    request.on('data', function (chunk) { bodyChunks.push(chunk); });
    request.on('error', function () {
        try { response.destroy(); } catch (err) {}
    });

    request.on('end', function () {
        var requestBody = Buffer.concat(bodyChunks);
        var isTvPage = requestPath === '/tv' || requestPath.indexOf('/tv?') === 0;

        httpsRequest({
            hostname: hostname,
            port: 443,
            method: request.method,
            path: requestPath,
            headers: request.headers,
            hostHeader: hostHeader,
            body: requestBody
        }, function (err, res) {
            if (err) {
                log('MITM error ' + request.method + ' ' + hostname + shortPath(requestPath) + ': ' + (err && err.message || err));
                try {
                    response.writeHead(502, { 'Content-Type': 'text/plain', 'Connection': 'close' });
                    response.end('Bad Gateway');
                } catch (e) {}
                return;
            }

            var responseHeaders = {};
            for (var key in res.headers) {
                if (Object.prototype.hasOwnProperty.call(res.headers, key)) responseHeaders[key] = res.headers[key];
            }

            delete responseHeaders['connection'];
            delete responseHeaders['keep-alive'];
            delete responseHeaders['transfer-encoding'];
            delete responseHeaders['proxy-connection'];

            var contentType = String(res.headers['content-type'] || '').toLowerCase();
            var body = res.body;

            if (isTvPage && res.statusCode === 200 && contentType.indexOf('text/html') !== -1) {
                delete responseHeaders['content-security-policy'];
                delete responseHeaders['content-security-policy-report-only'];
                delete responseHeaders['content-length'];
                delete responseHeaders['content-encoding'];

                responseHeaders['content-security-policy'] = buildCsp();
                responseHeaders['content-encoding'] = 'identity';
                responseHeaders['connection'] = 'close';

                var html = body.toString('utf8');
                html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy(?:-Report-Only)?["']?[^>]*>/gi, '');
                html = injectUserscript(html);
                body = toBuffer(html, 'utf8');
                responseHeaders['content-length'] = String(body.length);

                refreshUserscript();
                log('MITM ' + request.method + ' ' + hostname + shortPath(requestPath) + ' -> ' + res.statusCode + ' injected (' + body.length + ' bytes, ' + (Date.now() - started) + 'ms)');
            } else {
                responseHeaders['content-length'] = String(body.length);
                responseHeaders['connection'] = 'close';
                log('MITM ' + request.method + ' ' + hostname + shortPath(requestPath) + ' -> ' + res.statusCode + ' (' + body.length + ' bytes, ' + (Date.now() - started) + 'ms)');
            }

            try {
                response.writeHead(res.statusCode, responseHeaders);
                response.end(body);
            } catch (e) {
                try { response.destroy(); } catch (e2) {}
            }
        });
    });
}

var httpServer = http.createServer(handleMitmRequest);

function tunnel(hostname, port, clientSocket, initialData) {
    var targetSocket = net.connect(port, hostname, function () {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (initialData && initialData.length) targetSocket.write(initialData);
        clientSocket.pipe(targetSocket);
        targetSocket.pipe(clientSocket);
    });

    targetSocket.on('error', function (err) {
        log('TUNNEL error ' + hostname + ':' + port + ': ' + (err && err.message || err));
        try { clientSocket.destroy(); } catch (e) {}
    });
    clientSocket.on('error', function () {
        try { targetSocket.destroy(); } catch (e) {}
    });
}

function mitm(hostname, port, clientSocket, initialData) {
    var secured = false;
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    clientSocket.on('error', function (err) {
        log('MITM client socket error for ' + hostname + ': ' + (err && err.message || err));
        try { clientSocket.destroy(); } catch (e) {}
    });
    clientSocket.on('close', function () {
        if (!secured) log('MITM app closed ' + hostname + ' before TLS finished (it likely rejected the proxy certificate)');
    });

    var tlsServer = tls.createServer({ key: LEAF_KEY, cert: getLeafCert() }, function (tlsSocket) {
        secured = true;
        httpServer.emit('connection', tlsSocket);
    });

    tlsServer.on('tlsClientError', function (err) {
        log('MITM TLS error for ' + hostname + ': ' + (err && err.message || err));
        try { clientSocket.destroy(); } catch (e) {}
    });

    if (initialData && initialData.length) clientSocket.unshift(initialData);
    tlsServer.emit('connection', clientSocket);
}

function sendText(response, status, contentType, text) {
    var body = toBuffer(text, 'utf8');
    response.writeHead(status, {
        'Content-Type': contentType,
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Connection': 'close'
    });
    response.end(body);
}

function statusJson() {
    var certFiles = [];
    try {
        certFiles = fs.readdirSync(CONTENT_DST + '/ssl/certs');
    } catch (err) {}

    return JSON.stringify({
        version: VERSION,
        label: LABEL,
        node: process.version,
        pid: process.pid,
        uptimeMs: Date.now() - STARTED_AT,
        proxyPort: PROXY_PORT,
        cobaltReady: cobaltReady,
        contentDir: CONTENT_DST,
        contentExists: fs.existsSync(CONTENT_DST),
        certFiles: certFiles,
        userscriptSource: userscriptSource,
        userscriptBytes: userscriptText.length,
        userscriptUpdatedAt: lastUserscriptUpdate || null
    }, null, 2);
}

var proxyServer = http.createServer(function (request, response) {
    var requestPath = request.url || '/';

    if (requestPath.indexOf('/__vtlog') === 0) {
        var logText = '';
        try { logText = fs.readFileSync(LOG_FILE, 'utf8'); } catch (err) { logText = '(no log yet)'; }
        sendText(response, 200, 'text/plain; charset=utf-8', logText);
        return;
    }

    if (requestPath.indexOf('/__vtready') === 0) {
        sendText(response, 200, 'text/plain; charset=utf-8', cobaltReady ? '1' : '0');
        return;
    }

    if (requestPath.indexOf('/__vtuserstyles') === 0) {
        sendText(response, 200, 'application/json; charset=utf-8', JSON.stringify(readUserstyles()));
        return;
    }

    if (requestPath.indexOf('/__vtstatus') === 0) {
        sendText(response, 200, 'application/json; charset=utf-8', statusJson());
        return;
    }

    var target = url.parse(requestPath);
    if (!target.hostname) {
        response.writeHead(400, { 'Content-Type': 'text/plain' });
        response.end('Bad Request');
        return;
    }

    logOnce('http:' + target.hostname, 'HTTP proxy request for ' + target.hostname);

    var targetRequest = http.request({
        hostname: target.hostname,
        port: target.port || 80,
        method: request.method,
        path: (target.pathname || '/') + (target.search || ''),
        headers: request.headers
    }, function (targetResponse) {
        response.writeHead(targetResponse.statusCode, targetResponse.headers);
        targetResponse.pipe(response);
    });

    targetRequest.on('error', function (err) {
        log('HTTP proxy error for ' + target.hostname + ': ' + (err && err.message || err));
        try { response.destroy(); } catch (e) {}
    });
    request.pipe(targetRequest);
});

proxyServer.on('connect', function (request, clientSocket, initialData) {
    var parts = String(request.url || '').split(':');
    var hostname = parts[0];
    var port = parseInt(parts[1] || '443', 10);

    if (hostname === 'youtube.com' || endsWith(hostname, '.youtube.com')) {
        log('CONNECT ' + hostname + ':' + port + ' (MITM) from ' + clientSocket.remoteAddress);
        mitm(hostname, port, clientSocket, initialData);
    } else {
        logOnce('tunnel:' + hostname, 'CONNECT ' + hostname + ':' + port + ' (tunnel)');
        tunnel(hostname, port, clientSocket, initialData);
    }
});

proxyServer.on('clientError', function (err, socket) {
    try { socket.destroy(); } catch (e) {}
});

proxyServer.on('error', function (err) {
    log('proxy server error: ' + (err && err.stack || err));
});

process.on('uncaughtException', function (err) {
    log('uncaughtException: ' + (err && err.stack || err));
});

process.on('unhandledRejection', function (err) {
    log('unhandledRejection: ' + (err && err.stack || err));
});

rotateLog();
log('service ' + VERSION + ' (' + LABEL + ') starting (node ' + process.version + ', pid ' + process.pid + ')');

try {
    if (!fs.existsSync(USERSTYLES_DIR)) mkdirp(USERSTYLES_DIR);
} catch (err) {}

loadCachedUserscript();

var setupStart = Date.now();
try {
    cobaltReady = setupCobalt();
} catch (err) {
    log('cobalt setup error: ' + (err && err.stack || err));
}

log('cobalt setup: ' + cobaltReady + ' (' + (Date.now() - setupStart) + 'ms)');
if (!cobaltReady) {
    log('cobalt source not found or copy failed; checked: ' + COBALT_SOURCES.join(', '));
}

refreshUserscript();

proxyServer.listen(PROXY_PORT, '0.0.0.0', function () {
    log('proxy listening on 0.0.0.0:' + PROXY_PORT);
});

// To avoid issues on newer versions of Tizen.
module.exports = {
    onStart: function () {},
    onRequest: function () {},
    onStop: function () {}
};
