#!/usr/bin/env node
// Builds the Samsung TV shell (VacuumTube-TV.wgt) and the timeFool userscript
// (VacuumTube-TV.user.js) into dist/. Uses only Node built-ins, openssl and zip.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tvDir = path.join(root, 'tv')
const distDir = path.join(root, 'dist')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version
const publish = (pkg.build && pkg.build.publish) || {}
const repo = `${publish.owner || 'Tealcamp8'}/${publish.repo || 'VacuumTube-TimeFool'}`

function run(command, args, cwd) {
    const result = spawnSync(command, args, { cwd, encoding: 'utf8' })
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr || result.stdout}`)
    }
    return result.stdout
}

function tlv(tag, content) {
    let length
    if (content.length < 0x80) {
        length = Buffer.from([ content.length ])
    } else {
        const bytes = []
        let n = content.length
        while (n > 0) {
            bytes.unshift(n & 0xff)
            n >>= 8
        }
        length = Buffer.from([ 0x80 | bytes.length, ...bytes ])
    }
    return Buffer.concat([ Buffer.from([ tag ]), length, content ])
}

function readTlv(buf, offset) {
    const tag = buf[offset]
    let len = buf[offset + 1]
    let header = 2
    if (len & 0x80) {
        const count = len & 0x7f
        len = 0
        for (let i = 0; i < count; i++) len = (len << 8) | buf[offset + 2 + i]
        header = 2 + count
    }
    return { tag, offset, header: offset + header, length: len, end: offset + header + len }
}

function children(buf, start, end) {
    const out = []
    let p = start
    while (p < end) {
        const item = readTlv(buf, p)
        out.push(item)
        p = item.end
    }
    return out
}

// NSS/Starboard cert store hash names, matching what Cobalt looks up in ssl/certs
function certHashes(caPem, commonName) {
    const der = Buffer.from(caPem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64')
    const cert = readTlv(der, 0)
    const certChildren = children(der, cert.header, cert.end)
    const tbs = certChildren[0]
    const tbsChildren = children(der, tbs.header, tbs.end)
    const subject = tbsChildren[0].tag === 0xa0 ? tbsChildren[5] : tbsChildren[4]
    const subjectDer = der.subarray(subject.offset, subject.end)

    const oid = Buffer.from([ 0x06, 0x03, 0x55, 0x04, 0x03 ])
    const attr = tlv(0x30, Buffer.concat([ oid, tlv(0x0c, Buffer.from(commonName, 'utf8')) ]))
    const expected = tlv(0x30, tlv(0x31, attr))

    if (!subjectDer.equals(expected)) {
        throw new Error('CA subject DER does not match the expected UTF8String CN encoding')
    }

    const md5 = crypto.createHash('md5').update(subjectDer).digest().readUInt32LE(0).toString(16).padStart(8, '0')

    const canonical = commonName.replace(/\s+/g, ' ').trim().toLowerCase()
    const canonicalSet = tlv(0x31, tlv(0x30, Buffer.concat([ oid, tlv(0x0c, Buffer.from(canonical, 'utf8')) ])))
    const sha1 = crypto.createHash('sha1').update(canonicalSet).digest().readUInt32LE(0).toString(16).padStart(8, '0')

    return { sha1, md5 }
}

function buildUserscript() {
    const timeFoolFiles = [
        'timeFool/packages/core/index.js',
        'timeFool/packages/youtube-tv/tiles.js',
        'timeFool/packages/youtube-tv/filter.js',
        'timeFool/packages/youtube-tv/dialog.js',
        'timeFool/packages/youtube-tv/install.js'
    ]

    const preloadFiles = [
        'src/preload/util/functions.js',
        'src/preload/util/patchFunction.js',
        'src/preload/util/css.js',
        'src/preload/util/ui.js',
        'src/preload/util/shortcuts.js',
        'src/preload/util/configOverrides.js',
        'src/preload/util/jsonModifiers.js',
        'src/preload/util/xhrModifiers.js',
        'src/preload/util/resolveCommandModifiers.js',
        'src/preload/util/localeProvider.js',
        'src/preload/util/controller.js',
        'src/preload/modules/adblock.js',
        'src/preload/modules/block-continue-watching.js',
        'src/preload/modules/block-sign-in-popup.js',
        'src/preload/modules/controller-support.js',
        'src/preload/modules/css.js',
        'src/preload/modules/default-guest-mode.js',
        'src/preload/modules/dearrow.js',
        'src/preload/modules/disable-direct-sign-in.js',
        'src/preload/modules/encryption-notice.js',
        'src/preload/modules/fix-reloads.js',
        'src/preload/modules/fix-voice.js',
        'src/preload/modules/guide-tabs.js',
        'src/preload/modules/h264ify.js',
        'src/preload/modules/hide-shorts.js',
        'src/preload/modules/keybinds.js',
        'src/preload/modules/low-memory-mode.js',
        'src/preload/modules/mouse.js',
        'src/preload/modules/music-mode/index.js',
        'src/preload/modules/music-mode/player-response.js',
        'src/preload/modules/no-f11.js',
        'src/preload/modules/pause-on-blur.js',
        'src/preload/modules/remaining-time.js',
        'src/preload/modules/remove-super-resolution.js',
        'src/preload/modules/return-youtube-dislike.js',
        'src/preload/modules/screensaver.js',
        'src/preload/modules/sponsorblock.js',
        'src/preload/modules/speed-control/index.js',
        'src/preload/modules/support-webp.js',
        'src/preload/modules/touch-support.js',
        'src/preload/modules/ultrawide.js',
        'src/preload/modules/userstyles.js',
        'src/preload/modules/voice-privacy-notice.js',
        'src/preload/modules/volume-control/index.js'
    ]

    const bootModules = preloadFiles
        .filter((file) => file.startsWith('src/preload/modules/'))
        .map((file) => '/' + file)

    const virtualFiles = {}
    const localeDir = path.join(root, 'locale')
    for (const name of fs.readdirSync(localeDir)) {
        if (!name.endsWith('.json')) continue
        virtualFiles['/locale/' + name] = fs.readFileSync(path.join(localeDir, name), 'utf8')
    }
    for (const file of [
        'src/preload/style.css',
        'src/preload/modules/speed-control/style.css',
        'src/preload/modules/volume-control/style.css'
    ]) {
        virtualFiles['/' + file] = fs.readFileSync(path.join(root, file), 'utf8')
    }

    const moduleDefs = preloadFiles.map((file) => {
        const id = '/' + file
        const source = fs.readFileSync(path.join(root, file), 'utf8')
        return `__vtDefine(${JSON.stringify(id)}, function (require, module, exports, __dirname, __filename, process) {\n${source}\n});`
    })

    const parts = [
        `// VacuumTube TV userscript ${version}`,
        '// Generated by tv/build.mjs - do not edit the built file.',
        '(function () { if (typeof globalThis === "undefined") { window.globalThis = window; } })();'
    ]

    const appendFile = (file) => {
        parts.push(`\n// ---- ${file} ----\n`)
        parts.push(fs.readFileSync(path.join(root, file), 'utf8'))
    }

    for (const file of timeFoolFiles) appendFile(file)

    parts.push('\n// ---- preload virtual files ----\n')
    parts.push(`globalThis.__VT_VIRTUAL_FS = ${JSON.stringify(virtualFiles)};`)
    parts.push(`globalThis.__VT_BOOT_MODULES = ${JSON.stringify(bootModules)};`)

    appendFile('tv/userscript/preload-shim.js')

    parts.push('\n// ---- upstream VacuumTube preload modules ----\n')
    parts.push(moduleDefs.join('\n\n'))

    appendFile('tv/userscript/settings-tv.js')
    appendFile('tv/userscript/host-tv.js')

    return parts.join('\n')
}

function main() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-tv-'))

    try {
        const caName = 'VacuumTube TV Proxy CA'
        const caDir = path.join(tmp, 'ca')
        fs.mkdirSync(path.join(caDir, 'newcerts'), { recursive: true })
        fs.writeFileSync(path.join(caDir, 'index.txt'), '')
        fs.writeFileSync(path.join(caDir, 'serial'), '1000\n')
        fs.writeFileSync(path.join(caDir, 'ca.cnf'), [
            '[ ca ]',
            'default_ca = CA_default',
            '',
            '[ CA_default ]',
            `dir = ${caDir}`,
            'database = $dir/index.txt',
            'new_certs_dir = $dir/newcerts',
            'certificate = $dir/ca.crt',
            'serial = $dir/serial',
            'private_key = $dir/ca.key',
            'default_md = sha256',
            'policy = policy_any',
            'x509_extensions = v3_ca',
            'unique_subject = no',
            '',
            '[ policy_any ]',
            'commonName = supplied',
            '',
            '[ v3_ca ]',
            'basicConstraints = critical,CA:TRUE',
            'keyUsage = critical,keyCertSign,cRLSign',
            'subjectKeyIdentifier = hash',
            '',
            '[ v3_leaf ]',
            'basicConstraints = critical,CA:FALSE',
            'keyUsage = critical,digitalSignature,keyEncipherment',
            'extendedKeyUsage = serverAuth',
            'subjectAltName = DNS:youtube.com,DNS:*.youtube.com,DNS:www.youtube.com',
            'subjectKeyIdentifier = hash',
            'authorityKeyIdentifier = keyid,issuer',
            ''
        ].join('\n'))

        // Valid from 1970 to 2099 so a TV clock that is wrong (for example 1970 on a cold boot)
        // never rejects the proxy certificate.
        const startDate = '19700101000000Z'
        const endDate = '20991231235959Z'

        run('openssl', [
            'req', '-new', '-newkey', 'rsa:2048', '-nodes',
            '-keyout', 'ca.key', '-out', 'ca.csr',
            '-subj', `/CN=${caName}`, '-utf8'
        ], caDir)

        run('openssl', [
            'ca', '-batch', '-selfsign', '-config', 'ca.cnf',
            '-keyfile', 'ca.key', '-in', 'ca.csr', '-out', 'ca.crt',
            '-startdate', startDate, '-enddate', endDate,
            '-extensions', 'v3_ca', '-notext'
        ], caDir)

        // The leaf certificate is created on the TV at runtime (valid for 397 days from the TV's
        // clock), so only the leaf key pair is needed at build time.
        run('openssl', [ 'genrsa', '-out', 'leaf.key', '2048' ], caDir)

        const caCert = fs.readFileSync(path.join(caDir, 'ca.crt'), 'utf8')
        const caKey = fs.readFileSync(path.join(caDir, 'ca.key'), 'utf8')
        const leafKey = fs.readFileSync(path.join(caDir, 'leaf.key'), 'utf8')
        const leafSpki = crypto.createPublicKey(leafKey).export({ type: 'spki', format: 'der' }).toString('base64')
        const hashes = certHashes(caCert, caName)

        const userscript = buildUserscript()
        fs.mkdirSync(distDir, { recursive: true })
        fs.writeFileSync(path.join(distDir, 'VacuumTube-TV.user.js'), userscript)

        const serviceTemplate = fs.readFileSync(path.join(tvDir, 'service', 'index.js'), 'utf8')
        const replacements = {
            __CA_CERT__: JSON.stringify(caCert),
            __CA_KEY__: JSON.stringify(caKey),
            __LEAF_KEY__: JSON.stringify(leafKey),
            __LEAF_SPKI__: JSON.stringify(leafSpki),
            __CA_HASH_SHA1__: JSON.stringify(hashes.sha1),
            __CA_HASH_MD5__: JSON.stringify(hashes.md5),
            __BUNDLED_USERSCRIPT__: JSON.stringify(userscript),
            __VERSION__: JSON.stringify(version)
        }

        const stage = path.join(tmp, 'wgt')
        const starterStage = path.join(tmp, 'wgt-starter')
        for (const dir of [ stage, starterStage ]) {
            fs.mkdirSync(path.join(dir, 'service'), { recursive: true })
            fs.copyFileSync(path.join(root, 'assets', 'icon.png'), path.join(dir, 'icon.png'))
        }

        function writeService(dir, label) {
            let service = serviceTemplate
            const values = Object.assign({}, replacements, { __LABEL__: JSON.stringify(label) })
            for (const [ key, value ] of Object.entries(values)) {
                service = service.replace(key, () => value)
            }
            for (const placeholder of Object.keys(replacements).concat('__LABEL__')) {
                if (service.indexOf(placeholder) !== -1) {
                    throw new Error(`unreplaced placeholder ${placeholder} in service bundle`)
                }
            }
            fs.writeFileSync(path.join(dir, 'service', 'index.js'), service)
        }

        function zipPackage(dir, name) {
            const wgt = path.join(distDir, name)
            if (fs.existsSync(wgt)) fs.unlinkSync(wgt)
            run('zip', [ '-r', '-X', '-q', wgt, 'config.xml', 'index.html', 'icon.png', 'service' ], dir)
            console.log(`Built dist/${name} (${fs.statSync(wgt).size} bytes)`)
        }

        fs.writeFileSync(path.join(stage, 'config.xml'), fs.readFileSync(path.join(tvDir, 'config.xml'), 'utf8').replace('__VERSION__', version))
        fs.writeFileSync(path.join(stage, 'index.html'), fs.readFileSync(path.join(tvDir, 'index.html'), 'utf8'))
        writeService(stage, 'player')
        zipPackage(stage, 'VacuumTube-TV.wgt')

        fs.writeFileSync(path.join(starterStage, 'config.xml'), fs.readFileSync(path.join(tvDir, 'starter', 'config.xml'), 'utf8').replace('__VERSION__', version))
        fs.writeFileSync(path.join(starterStage, 'index.html'), fs.readFileSync(path.join(tvDir, 'starter', 'index.html'), 'utf8'))
        writeService(starterStage, 'starter')
        zipPackage(starterStage, 'VacuumTube-TV-Starter.wgt')

        console.log(`Built dist/VacuumTube-TV.user.js (${Buffer.byteLength(userscript)} bytes)`)
        console.log(`CA cert hashes: sha1=${hashes.sha1} md5=${hashes.md5}`)
        console.log(`Userscript source: https://github.com/${repo}/releases/latest/download/VacuumTube-TV.user.js`)
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
    }
}

main()
