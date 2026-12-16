// Older single-device requests have no explicit counts; preserve their semantics.
module.exports = r => ({
  id: String(r._id), modelId: String(r.modelId), status: r.status, createdAt: r.createdAt,
  batch: String(r.batch || r._id), purpose: r.purpose || '',
  quantity: r.quantity || 1, requestedQuantity: r.requestedQuantity ?? null,
  quotaScope: r.quotaScope || null, quotaTeamId: r.quotaTeamId || null, quotaTeamName: r.quotaTeamName || '', quotaUsed: r.quotaUsed ?? null,
  requestLimit: r.requestLimit ?? null, exceedsQuota: !!r.exceedsQuota, excessReason: r.excessReason || '', rejectReason: r.rejectReason || '',
  reservedQuantity: r.reservedQuantity ?? (r.status === 'approved' ? 1 : 0),
  loanedQuantity: r.loanedQuantity ?? (r.status === 'loaned' ? 1 : 0),
  returnedQuantity: r.returnedQuantity ?? (r.status === 'returned' ? 1 : 0),
  releasedQuantity: r.releasedQuantity ?? (r.status === 'released' ? 1 : 0),
})
