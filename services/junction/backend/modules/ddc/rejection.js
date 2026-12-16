const { fail } = require('./http')

function mode(data) {
    if (data.rejectionMode !== undefined && (!['return', 'final'].includes(data.rejectionMode) || data.decision !== 'rejected')) fail(400, '不通过处理方式无效')
    // Cached older clients keep the original resubmittable behavior.
    return data.rejectionMode || 'return'
}
function state(r) {
    const rejectionMode = r?.status === 'rejected' ? r.ddcReview?.rejectionMode || null : null
    return { rejectionMode, canResubmit: r?.status === 'rejected' && rejectionMode !== 'final' }
}
module.exports = { mode, state }
