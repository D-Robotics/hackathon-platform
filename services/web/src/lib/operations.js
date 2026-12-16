// Hardware operations log: the label of each command and a one-line summary of what it did,
// shared by the 记录 tab and its CSV export.
import * as material from './material'

export const COMMANDS = { markAsset: '标记设备状态', setCategory: '调整设备分类', setRequestLimit: '调整申请配额', updateModel: '编辑型号', setArchived: '上架/下架', apply: '申请', request: '申请', cancel: '撤销申请', approve: '批准', reject: '拒绝', reserve: '预留', release: '释放', checkout: '借出', return: '归还', restore: '复检入库', createModel: '创建型号', addAssets: '入库', verifyEntry: '入场核验', checkoutBatch: '批量借出', returnBatch: '批量归还' }

// The API resolves ids to codes and names (refs); a device it cannot find any more reads 已删除的设备.
export function summary(o, dir) {
  const d = o.data || {}, parts = [], refs = o.refs || {}
  const asset = id => (refs.assets?.[id] ? '设备 ' + refs.assets[id] : '已删除的设备')
  if (d.assetId) parts.push(asset(d.assetId))
  if (d.modelId) parts.push(dir.model(d.modelId))
  if (d.name) parts.push(d.name)
  if (d.title) parts.push([d.title, d.variant].filter(Boolean).join(' '))
  if (d.items) parts.push(d.items.map(i => i.modelId ? `${dir.model(i.modelId)} × ${i.quantity}` : [asset(i.assetId), i.condition && ({ normal: '完好归还', damaged: '损坏归还', lost: '登记丢失' }[i.condition] || i.condition), i.note && `说明：${i.note}`].filter(Boolean).join(' · ')).join('；'))
  if (d.purpose) parts.push('用途：' + d.purpose)
  if (d.archived !== undefined) parts.push(d.archived ? '下架' : '恢复上架')
  if (d.prefix) parts.push(`${d.prefix} × ${d.quantity}`)
  if (d.userId) parts.push(dir.person(d.userId))
  if (d.condition) parts.push({ normal: '完好', damaged: '损坏', lost: '丢失' }[d.condition])
  if (o.command === 'markAsset' && d.state) parts.push(material.ASSET_STATE[d.state] || d.state)
  if (d.direction) parts.push(`${d.direction === 'exit' ? '离场' : '入场'} · ${d.checkpoint}`)
  if (d.note) parts.push(d.note)
  if (o.result?.status) parts.push('→ ' + (material.REQUEST_STATUS[o.result.status] || material.ASSET_STATE[o.result.status] || o.result.status))
  return parts.join(' · ') || '—'
}
