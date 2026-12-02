const tiles = require('./tiles.js')
const filter = require('./filter.js')
const dialog = require('./dialog.js')
const install = require('./install.js')

module.exports = {
    install: install.install,
    createDialog: dialog.createDialog,
    pruneResponse: filter.pruneResponse,
    getTileDuration: tiles.getTileDuration,
    getVideoLength: tiles.getVideoLength,
    parseDuration: tiles.parseDuration
}
