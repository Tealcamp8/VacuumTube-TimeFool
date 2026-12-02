const assert = require('node:assert/strict')
const test = require('node:test')

const cases = require('../spec/policy-cases.json')
const { decide } = require('../packages/core/index.js')

for (let item of cases) {
    test(`policy: ${item.name}`, () => {
        assert.deepEqual(decide(item.state), item.expect)
    })
}
