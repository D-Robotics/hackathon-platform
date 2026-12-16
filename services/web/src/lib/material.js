import { get, newIdempotencyKey, write } from './api'
import { EVENT_SLUG } from './config'

// Devices (/api/material). Writes carry an Idempotency-Key; asset changes also carry the
// version that was read.
const slug = encodeURIComponent(EVENT_SLUG)
const mat = `/api/material/events/${slug}`
const query = params => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  return q.size ? '?' + q : ''
}
const act = (command, data) => write('POST', `${mat}/actions/${command}`, data)

// Participant: state carries the personal code (DDC:U:…) shown for check-out, pick-up and entry.
export const state = () => get(`${mat}/state`)
const paths = { identityChecks: 'identity-checks', planningResources: 'planning-resources' }
export const list = (name, params) => get(`${mat}/${paths[name] || name}${query(params)}`)

export const requestModel = (modelId, quantity = 1, excessReason = '') => act('request', { modelId, quantity, excessReason })
export const cancelRequest = requestId => act('cancel', { requestId })
// Several devices in one application, sharing one purpose. items: [{ modelId, quantity, excessReason }]
export const apply = (purpose, items) => act('apply', { purpose, items })
export const cancelApplication = batchId => act('cancel', { batchId })

// Organisers
export const scan = code => write('POST', `${mat}/scan`, { code })
export const createModel = data => act('createModel', data)
export const addAssets = (modelId, prefix, quantity) => act('addAssets', { modelId, prefix, quantity })
// items: [{ requestId, quantity }] to grant fewer devices (0 rejects that row); reason is shown to the participant.
export const approve = (batchId, items, reason = '') => act('approve', { batchId, ...(items ? { items, reason } : {}) })
// The reason is shown to the participant with the rejected application.
export const reject = (batchId, reason = '') => act('reject', { batchId, reason })
export const updateModel = (model, data) => act('updateModel', { modelId: model.id, version: model.version || 0, ...data })
export const setArchived = (modelId, archived) => act('setArchived', { modelId, archived })
// The full name shown everywhere: 名称 followed by 型号.
export const modelLabel = m => (m ? [m.title ?? m.name, m.variant].filter(Boolean).join(' ') : '—')
export const reserve = (asset, userId, note) => act('reserve', { assetId: asset.id, version: asset.version, userId, note })
export const release = (asset, note) => act('release', { assetId: asset.id, version: asset.version, note })
export const checkout = (asset, assetCode, participantCode) => act('checkout', { assetId: asset.id, version: asset.version, assetCode, participantCode, accessoriesChecked: true })
export const returnAsset = (asset, condition, note, participantCode) =>
  act('return', { assetId: asset.id, version: asset.version, condition, note, accessoriesChecked: true, ...(participantCode ? { participantCode } : {}) })
// A scanned device returned at the desk without the participant's personal code; the server
// still checks the scanned device code. item: { assetId, version, code }
export const returnScanned = (item, condition, note) =>
  act('return', { assetId: item.assetId, version: item.version, assetCode: item.code, condition, note, accessoriesChecked: true })
export const restore = (asset, note) => act('restore', { assetId: asset.id, version: asset.version, note })
// An idle device straight to maintenance, lost or retired, with a note.
export const markAsset = (asset, state, note) => act('markAsset', { assetId: asset.id, version: asset.version, state, note })
export const verifyEntry = (participantCode, direction, checkpoint) => act('verifyEntry', { participantCode, direction, checkpoint, identityChecked: true })

// 连续扫码批量借还 (V13): one atomic request for the whole queue, with the same
// lending permissions as the single actions. `key` is provided by the caller so an
// uncertain outcome (network error, 5xx) can be retried with the same request id and
// the server replays the first result instead of applying the batch twice.
// items: [{ assetId, version, assetCode, accessoriesChecked, condition?, note? }]
export const checkoutBatch = (participantCode, items, key = newIdempotencyKey()) =>
  write('POST', `${mat}/actions/checkoutBatch`, { participantCode, items }, { key })
export const returnBatch = (participantCode, items, key = newIdempotencyKey()) =>
  write('POST', `${mat}/actions/returnBatch`, { participantCode, items }, { key })

export const REQUEST_STATUS = { partiallyLoaned: '分批借用中', partiallyReturned: '部分归还', pending: '待审批', approved: '已批准 · 待领取', rejected: '未批准', cancelled: '已撤销', loaned: '已借出', returned: '已归还', released: '已释放' }
// A reservation nobody has collected after this long is flagged (the event runs 48 hours); the API
// filter uses the same window (backend modules/material/asset-filter.js OVERDUE_HOURS).
export const RESERVATION_OVERDUE_HOURS = 6
export const OVERDUE_LABEL = `超 ${RESERVATION_OVERDUE_HOURS} 小时未领取`
export const ASSET_STATE = { available: '可借', reserved: '已预留', loaned: '已借出', maintenance: '维修中', lost: '丢失', retired: '已退役' }


export const setRequestLimit = (modelId, requestLimit, version) => act('setRequestLimit', { modelId, requestLimit, version })

export const CATEGORIES = ['计算与开发板', '视觉与相机', '机器人平台', '电机与驱动', '音频与交互', '工具与工位', '存储与配件', '其他设备']
export const setCategory = (modelId, category, version) => act('setCategory', { modelId, category, version })

// The API computes identical outcomes for participant and administrator views.
export const requestStatus = row => row.statusLabel || REQUEST_STATUS[row.status] || row.status
// The organiser list: where a request stands, in one short word. What happened to the devices
// (damaged, lost) shows as counted tags beside 超额 instead.
export const REQUEST_STAGE = { pending: '待审批', rejected: '未批准', cancelled: '已撤销', approved: '待领取', partiallyLoaned: '部分借出', loaned: '借出中', partiallyReturned: '部分归还', returned: '已归还', damaged: '已归还', lost: '已结束', mixedOutcome: '已结束', released: '已释放' }
export const requestStage = row => (row.status === 'returned' && row.releasedQuantity ? '已结束' : REQUEST_STAGE[row.status] || row.status)
export const requestProgress = row => `待领取 ${row.reservedQuantity || 0} · 在借 ${row.loanedQuantity || 0} · 完好归还 ${row.returnedQuantity || 0} · 损坏 ${row.damagedQuantity || 0} · 丢失 ${row.lostQuantity || 0}${row.releasedQuantity ? ` · 已释放 ${row.releasedQuantity}` : ''}`
