const requestView = require('./request-view')
const COUNTS = ['reservedQuantity', 'loanedQuantity', 'returnedQuantity', 'damagedQuantity', 'lostQuantity', 'releasedQuantity']

// Describe the loan outcome independently of the asset's current state: repair or
// recovery must never rewrite what happened during this particular borrowing.
function summarize(items) {
    const totals = Object.fromEntries(COUNTS.map(k => [k, items.reduce((n, r) => n + (r[k] || 0), 0)]))
    const { reservedQuantity: reserved, loanedQuantity: loaned, returnedQuantity: returned, damagedQuantity: damaged, lostQuantity: lost, releasedQuantity: released } = totals
    const handled = returned + damaged + lost
    const pendingCount = items.filter(r => r.status === 'pending').length
    const hasPending = pendingCount > 0
    let status
    if (items.every(r => ['pending', 'rejected', 'cancelled'].includes(r.status))) status = hasPending ? 'pending' : (items.some(r => r.status === 'rejected') ? 'rejected' : 'cancelled')
    else if (reserved || loaned) status = handled ? 'partiallyReturned' : loaned ? (reserved ? 'partiallyLoaned' : 'loaned') : 'approved'
    else status = damaged && lost ? 'mixedOutcome' : lost ? 'lost' : damaged ? 'damaged' : returned ? 'returned' : 'released'
    const labels = { pending: '待审批', rejected: '未批准', cancelled: '已撤销', approved: '已批准 · 待领取', partiallyLoaned: '分批借用中', loaned: '已借出', partiallyReturned: returned || damaged ? '部分归还' : '部分处理', returned: released ? '已结束 · 部分归还' : '已归还', released: '已释放', damaged: '已归还 · 含损坏', lost: '已结束 · 含丢失', mixedOutcome: '已结束 · 含损坏和丢失' }
    let statusLabel = labels[status]
    if (status === 'partiallyReturned' && (damaged || lost)) statusLabel += ` · 含${damaged && lost ? '损坏和丢失' : damaged ? '损坏' : '丢失'}`
    if (hasPending && status !== 'pending') statusLabel += ` · 另有 ${pendingCount} 项待审批`
    return { ...totals, pendingCount, hasPending, status, statusLabel }
}

async function views(db, event, rows) {
    if (!rows.length) return []
    const loans = await db.collection('material_loans').find({ event, requestId: { $in: rows.map(r => r._id) }, active: false }).project({ requestId: 1, condition: 1 }).toArray()
    const counts = new Map()
    for (const loan of loans) {
        const id = String(loan.requestId), value = counts.get(id) || { normal: 0, damaged: 0, lost: 0 }
        if (Object.hasOwn(value, loan.condition)) value[loan.condition]++
        counts.set(id, value)
    }
    return rows.map(row => {
        const r = requestView(row), c = counts.get(r.id) || { normal: 0, damaged: 0, lost: 0 }
        // Old requests can have completed counts without linked loan history.
        const completed = Math.max(r.returnedQuantity, c.normal + c.damaged + c.lost)
        const item = { ...r, returnedQuantity: completed - c.damaged - c.lost, damagedQuantity: c.damaged, lostQuantity: c.lost }
        return { ...item, ...summarize([item]) }
    })
}
module.exports = { summarize, views }
