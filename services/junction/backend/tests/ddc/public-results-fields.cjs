const { test } = require('node:test')
const assert = require('node:assert/strict')
const { visibility, publicResults } = require('../../modules/ddc/result-fields')

const rows = ['Zulu', 'Alpha', 'Alpha'].map((name, i) => ({
    name, project: String(3 - i).padStart(24, '0'), rank: i + 1, total: 90 - i, privateNote: 'internal',
}))
const event = publicFields => ({ published: true, ddcResults: { published: true, round: 'prelim', rows, publicFields } })

for (const showRank of [true, false]) for (const showScore of [true, false]) {
    test('public results showRank=' + showRank + ' showScore=' + showScore, () => {
        const fields = { showRank, showScore }
        const data = publicResults(event(fields))
        assert.deepEqual(data.publicFields, fields)
        const expected = showRank ? rows : [rows[2], rows[1], rows[0]]
        assert.deepEqual(data.results.map(r => r.project), expected.map(r => r.project))
        for (const [i, row] of data.results.entries()) {
            assert.equal(Object.hasOwn(row, 'rank'), showRank)
            assert.equal(Object.hasOwn(row, 'total'), showScore)
            assert.equal(Object.hasOwn(row, 'privateNote'), false)
            if (showRank) assert.equal(row.rank, expected[i].rank)
            if (showScore) assert.equal(row.total, expected[i].total)
        }
        assert.deepEqual(publicResults(event(fields), { limit: 1 }).results, [data.results[0]])
        assert.deepEqual(publicResults(event(fields), { project: expected[0].project }).results, [data.results[0]])
    })
}

test('publication defaults and validation', () => {
    assert.deepEqual(publicResults(event()).publicFields, { showRank: true, showScore: true })
    assert.deepEqual(visibility({ showScore: false }), { showRank: true, showScore: false })
    for (const fields of [null, [], false, { showRank: 0 }, { showScore: 'false' }]) {
        assert.throws(() => visibility(fields), { status: 400 })
    }
    assert.deepEqual(publicResults({ ...event(), published: false }).results, [])
})
