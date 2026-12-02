const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

//ipcMain.handle throws on the second handler for a channel, which takes the whole app down at startup
function channelsIn(file) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8')
    const channels = []
    const finder = /ipcMain\.(?:handle|handleOnce|on|once)\(\s*'([^']+)'/g

    let match
    while ((match = finder.exec(source))) channels.push(match[1])

    return channels
}

test('no IPC channel is registered twice in the main process', () => {
    const files = fs.readdirSync(path.join(__dirname, '..', 'src')).filter(f => f.endsWith('.js'))
    const owners = new Map()
    const duplicates = []

    for (const file of files) {
        for (const channel of channelsIn(file)) {
            if (owners.has(channel)) duplicates.push(`${channel} (${owners.get(channel)} and ${file})`)
            else owners.set(channel, file)
        }
    }

    assert.deepEqual(duplicates, [], `channels registered twice: ${duplicates.join(', ')}`)
    assert.ok(owners.has('open-project-page'), 'the open-project-page handler is registered by the updater')
    assert.ok(owners.has('open-release-page'), 'the open-release-page handler is registered by the updater')
})
