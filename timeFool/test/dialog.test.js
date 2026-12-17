const assert = require('node:assert/strict')
const test = require('node:test')

const { CONTROLLER_KEYS, TV_KEYS } = require('../packages/youtube-tv/dialog.js')

//the regular ui maps controller buttons to these key codes itself (see the controller support
//module in VacuumTube), so the prompt has to follow the same codes to work like the rest of the ui
const expected = {
    32768: 'Enter',      //a
    32769: 'Escape',     //b
    32780: 'ArrowUp',    //dpad up
    32781: 'ArrowDown',  //dpad down
    32782: 'ArrowLeft',  //dpad left
    32783: 'ArrowRight', //dpad right
    32785: 'ArrowUp',    //left stick up
    32786: 'ArrowDown',  //left stick down
    32787: 'ArrowLeft',  //left stick left
    32788: 'ArrowRight'  //left stick right
}

test('dialog: the prompt follows the same controller key codes as the regular ui', () => {
    assert.deepEqual(CONTROLLER_KEYS, expected)
})

//cobalt only gives the tv remote's buttons as key codes, so the prompt maps those too
test('dialog: the prompt understands tv remote key codes', () => {
    assert.equal(TV_KEYS[37], 'ArrowLeft')
    assert.equal(TV_KEYS[38], 'ArrowUp')
    assert.equal(TV_KEYS[39], 'ArrowRight')
    assert.equal(TV_KEYS[40], 'ArrowDown')
    assert.equal(TV_KEYS[13], 'Enter')
    assert.equal(TV_KEYS[27], 'Escape')
    assert.equal(TV_KEYS[461], 'Escape')
    assert.equal(TV_KEYS[10009], 'Escape')
})
