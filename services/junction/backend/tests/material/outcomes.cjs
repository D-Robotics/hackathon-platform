const assert = require('assert/strict')
const { summarize, views } = require('../../modules/material/outcomes')
const row = values => ({ status: 'loaned', reservedQuantity: 0, loanedQuantity: 0, returnedQuantity: 0, ...values })
for (const statuses of [['cancelled', 'rejected'], ['rejected', 'cancelled'], ['cancelled', 'cancelled']]) {
    assert.equal(summarize(statuses.map(status => row({ status }))).status, statuses.includes('rejected') ? 'rejected' : 'cancelled')
}
assert.equal(summarize([row({ loanedQuantity: 2, returnedQuantity: 1 })]).statusLabel, '部分归还')
assert.equal(summarize([row({ reservedQuantity: 1, returnedQuantity: 1 })]).status, 'partiallyReturned')
assert.equal(summarize([row({ loanedQuantity: 1, damagedQuantity: 1 })]).statusLabel, '部分归还 · 含损坏')
assert.equal(summarize([row({ loanedQuantity: 1, lostQuantity: 1 })]).statusLabel, '部分处理 · 含丢失')
assert.equal(summarize([row({ returnedQuantity: 1 }), row({ damagedQuantity: 1 }), row({ lostQuantity: 1 })]).statusLabel, '已结束 · 含损坏和丢失')
assert.equal(summarize([row({ damagedQuantity: 1 })]).status, 'damaged')
assert.equal(summarize([row({ lostQuantity: 1 })]).status, 'lost')
assert.equal(summarize([row({ returnedQuantity: 3 })]).statusLabel, '已归还')
assert.equal(summarize([row({ status: 'rejected' })]).status, 'rejected')
;(async () => {
const db = { collection: () => ({ find: () => ({ project: () => ({ toArray: async () => [{ requestId: 'r', condition: 'normal' }, { requestId: 'r', condition: 'damaged' }, { requestId: 'r', condition: 'lost' }] }) }) }) }
const [r] = await views(db, 'event', [{ _id: 'r', modelId: 'm', status: 'returned', quantity: 3, returnedQuantity: 3 }])
assert.equal(r.returnedQuantity, 1); assert.equal(r.damagedQuantity, 1); assert.equal(r.lostQuantity, 1); assert.equal(r.status, 'mixedOutcome')
const [legacy] = await views(db, 'event', [{ _id: 'old', modelId: 'm', status: 'returned' }])
assert.equal(legacy.returnedQuantity, 1); assert.equal(legacy.status, 'returned')
console.log('PASS partial, normal, damaged, lost, mixed outcomes and historical counts')
})().catch(e => { console.error(e); process.exitCode = 1 })
