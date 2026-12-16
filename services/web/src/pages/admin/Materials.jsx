import { useCompactViewport } from '../../components/MobileViewport'
import { useCallback, useEffect, useRef, useState } from 'react'
import BatchLending from '../../components/BatchLending'
import FollowingColumns from '../../components/FollowingColumns'
import { CodeInput } from '../../components/codes'
import AssetLabelPreview from '../../components/AssetLabelPreview'
import '../../styles/material-design.css'
import { Page } from '../../components/Shell'
import { ActionButton, Alert, ConfirmDialog, Empty, Field, Loading, Modal, useAction, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { can } from '../../lib/permissions'
import { allPages } from '../../lib/csv'
import { formatFull, personName } from '../../lib/format'
import * as material from '../../lib/material'
import { ASSET_TONE, REQUEST_STAGE_TONE, REQUEST_TONE } from '../../lib/tones'
import { useSession } from '../../session'
import { useNavigate } from 'react-router'
import { COMMANDS, summary } from '../../lib/operations'
import { Pager, SearchBox, useFilterParams } from './useApplications'

export { COMMANDS, summary, itemsSummary }

const TABS = [['requests', '申请'], ['lending', '借还'], ['reservations', '预留'], ['models', '型号配额'], ['assets', '库存'], ['operations', '记录']]
const LENDING_TABS = ['lending']
const PAGE = 50
const STATE_TONE = ASSET_TONE
// 全部 comes first in every list and is where each list opens.
const LENDING_FILTERS = [['lending', '全部'], ['reserved', '待领取'], ['loaned', '待归还']]
const ASSET_FILTERS = [['', '全部'], ['inUse', '在册'], ...Object.entries(material.ASSET_STATE)]
const MODEL_FILTERS = [['', '全部'], ['listed', '在架'], ['archived', '已下架']]
// A reservation nobody has collected for this long is flagged for organisers to follow up or release.
function AssetTime({ asset }) {
  const at = asset.reservedAt || asset.loanedAt
  if (!at) return '—'
  return <>{asset.reservedAt ? '预留于' : '借出于'} {formatFull(at)}</>
}

// Names and models shared by every tab, read page by page. Stock changes only touch the models,
// so actions refresh those (reloadModels) rather than every participant as well.
function useDirectory() {
  const [dir, setDir] = useState({ people: [], models: [], loaded: false })
  const models = () => allPages((page, limit) => material.list('models', { page, limit }))
  const load = useCallback(async () => {
    const [people, list] = await Promise.all([allPages((page, limit) => material.list('people', { page, limit })), models()])
    setDir({ people, models: list, loaded: true })
  }, [])
  const reloadModels = useCallback(async () => { const list = await models(); setDir(d => ({ ...d, models: list })) }, [])
  useEffect(() => { load().catch(() => setDir(d => ({ ...d, loaded: true }))) }, [load])
  const person = id => personName(dir.people.find(p => p.id === id)?.name) || id
  const team = id => dir.people.find(p => p.id === id)?.teamName || ''
  const model = id => dir.models.find(m => m.id === id)?.name || '—'
  return { ...dir, person, team, model, reload: load, reloadModels }
}

export default function Materials() {
  const [params, update] = useFilterParams()
  const manager = can(useSession()?.access, 'materialManage')
  const tabs = manager ? TABS : TABS.filter(([k]) => LENDING_TABS.includes(k))
  const home = tabs[0][0]
  const requestedTab = params.get('tab')
  const tab = tabs.some(([k]) => k === requestedTab) ? requestedTab : home
  const page = Number(params.get('page')) || 1
  const dir = useDirectory()
  const props = { dir, page, params, update, manager, onPage: p => update({ page: String(p) }) }
  return (
    <Page wide className="material-admin">
      <div className="page-head"><div><h1 className="ui-h2">硬件实验室</h1></div></div>
      <div className="card card--flush">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="硬件实验室">
            {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => update({ tab: k === home ? '' : k, page: '', status: '', state: '', q: '', category: '', kind: '' })}>{label}</button>)}
          </div>
        </div>
        {!dir.loaded ? <Loading /> : {
          reservations: <Assets key="reservations" {...props} reservations />, requests: <Requests {...props} />, lending: <Assets key="lending" {...props} lending />, models: <Models {...props} />, assets: <Assets key="assets" {...props} />, operations: <Operations {...props} />,
        }[tab]}
      </div>
    </Page>
  )
}

// Lists refresh in the background while the tab is visible, and at once when it comes back.
// An unchanged answer keeps the same object, so the tab counts (useListCounts) reload only
// when the list really changed, not on every poll. `paused` holds the background refresh while
// a dialog works on a row, so the row cannot drop out from under it; a write still reloads.
export const POLL_MS = 15000
function usePaged(name, page, filters = {}, paused = false) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const revision = useRef(0)
  const last = useRef('')
  const key = JSON.stringify(filters)
  const load = useCallback(async () => {
    const current = ++revision.current
    try {
      const next = await material.list(name, { ...JSON.parse(key), page, limit: PAGE })
      if (current !== revision.current) return
      const text = JSON.stringify(next)
      if (text !== last.current) { last.current = text; setData(next) }
      setError(null)
    } catch (e) { if (current === revision.current) setError(e) }
  }, [name, page, key])
  useEffect(() => {
    setData(null); setError(null); last.current = ''; load()
    return () => { revision.current++ }
  }, [load])
  useEffect(() => {
    if (paused) return
    const refresh = () => { if (!document.hidden) load() }
    const timer = setInterval(refresh, POLL_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [load, paused])
  return { data, error, load }
}

function useListCounts(name, filters, data) {
  const key = JSON.stringify(filters)
  const [result, setResult] = useState({ key: '', counts: {} })
  useEffect(() => {
    let active = true
    Promise.all(Object.entries(JSON.parse(key)).map(async ([id, params]) => {
      try {
        const response = await material.list(name, { ...params, limit: 1 })
        return [id, response.pagination?.total]
      } catch { return [id, undefined] }
    })).then(entries => { if (active) setResult({ key, counts: Object.fromEntries(entries) }) })
    return () => { active = false }
  }, [name, key, data])
  return result.key === key ? result.counts : {}
}

function ListState({ error, data, onRetry, empty }) {
  if (error) return <div className="card-pad"><Alert tone="danger" title="无法加载" action={<button className="btn btn--ghost btn--sm" onClick={onRetry}>重试</button>}>{errorMessage(error)}</Alert></div>
  if (!data) return <Loading />
  if (!data.items.length) return <Empty mark="0">{empty}</Empty>
  return null
}

// Requests: one row per application (several devices, one purpose). The row opens the detail to decide.
const itemsText = (items, dir) => items.map(r => `${dir.model(r.modelId)} × ${r.quantity || 1}`).join('、')
// The list shows the first two devices; a longer request adds 等 N 种 · 共 M 件 (the full list is
// in the tooltip and the request dialog).
const itemsSummary = (items, dir) => {
  const head = itemsText(items.slice(0, 2), dir)
  return items.length > 2 ? `${head} 等 ${items.length} 种 · 共 ${items.reduce((n, r) => n + (r.quantity || 1), 0)} 件` : head
}
// One row of tabs, like every other list: 全部, then 待审批 and the later stages.
const REQUEST_FILTERS = [['', '全部'], ['pending', '待审批'], ['active', '进行中'], ['done', '已结束'], ['declined', '未批准或已撤销']]
const PARTIAL_REASONS = [
  '部分设备库存有限，优先保障核心设备',
  '超出队伍配额部分暂不批准',
  '先批准部分设备，后续按现场余量补领',
]
function Requests({ dir, page, params, update, onPage }) {
  const raw = params.get('status') || ''
  const filter = REQUEST_FILTERS.some(([k]) => k === raw) ? raw : ''
  const rawSort = params.get('sort') || ''
  const sort = ['oldest', 'newest'].includes(rawSort) ? rawSort : ''
  const q = params.get('q') || ''
  const [openId, setOpenId] = useState(null)
  const listParams = { status: filter, q, ...(sort ? { sort } : {}) }
  const { data, error, load } = usePaged('applications', page, listParams, !!openId)
  const counts = useListCounts('applications', Object.fromEntries(REQUEST_FILTERS.map(([k]) => [k, { status: k, q }])), data)
  const open = openId && data?.items.find(a => a.id === openId)
  useEffect(() => { setOpenId(null) }, [filter, sort, q, page])
  const fifoActive = sort === 'oldest' || (!sort && (filter === 'pending' || filter === ''))
  const nextSort = sort === 'oldest' ? 'newest' : sort === 'newest' ? 'oldest' : (filter === 'pending' || filter === '' ? 'newest' : 'oldest')
  const sortLabel = sort === 'oldest' ? '先提交优先 ↑' : sort === 'newest' ? '最新提交优先 ↓' : filter === 'pending' ? '先提交优先 ↑' : filter === '' ? '待审批先提交优先 ↑' : '最新提交优先 ↓'
  return <>
    <div className="toolbar material-toolbar">
      <div className="tabs" role="tablist" aria-label="申请筛选">
        {REQUEST_FILTERS.map(([k, label]) => <button key={k || 'all'} type="button" role="tab" aria-selected={filter === k} onClick={() => update({ status: k, sort: '', page: '' })}>{label}{counts[k] !== undefined && <em>{counts[k]}</em>}</button>)}
      </div>
      <span className="toolbar__spacer" />
      <button type="button" className="btn btn--quiet btn--sm material-sort-btn" aria-label="切换提交时间排序" title="点击切换提交时间排序" onClick={() => update({ sort: nextSort, page: '' })}>{sortLabel}</button>
      <SearchBox value={q} onChange={value => update({ q: value, page: '' })} placeholder="搜索申请人、团队或设备" />
    </div>
    <FollowingColumns key={open?.id || 'empty'} className={`material-review-workspace${open ? ' has-selection' : ''}`}><div className="material-review-list">
    {ListState({ error, data, onRetry: load, empty: q || (filter && filter !== 'pending') ? '没有符合条件的申请。' : filter === 'pending' ? '没有待审批的申请。' : '还没有设备申请。' }) || (
      <div className="table-wrap">
        <table className="table table--stack table--fixed material-requests-table">
          {/* The device column fits three tags (超额 · 损坏 N · 丢失 N) on one line. */}
          <colgroup><col style={{ width: 220 }} /><col style={{ width: 264 }} /><col /><col style={{ width: 188 }} /><col style={{ width: 176 }} /></colgroup>
          <thead><tr><th>申请人</th><th>设备</th><th>用途</th><th>{fifoActive ? '提交时间 ↑' : '提交时间 ↓'}</th><th>状态</th></tr></thead>
          <tbody>
            {data.items.map(a => (
              <tr key={a.id} className={`row-open${openId === a.id ? ' is-selected' : ''}`} onClick={() => { setOpenId(a.id); dir.reloadModels().catch(() => {}) }}>
                <td className="person" data-label="申请人"><button type="button" className="row-open__btn" aria-label={`查看 ${a.name} 的申请`}><b>{a.name}</b></button><span>{a.teamName || '未组队'}</span></td>
                <td className="admin-device-cell" title={itemsText(a.items, dir)} data-label="设备"><span className="clamp">{itemsSummary(a.items, dir)}</span><RequestFlags row={a} /></td>
                <td className={a.purpose ? 'admin-purpose-cell' : 'muted'} title={a.purpose} data-label="用途">{a.purpose ? <span className="clamp">{a.purpose}</span> : '未填写'}</td>
                <td className="num" data-label="提交时间">{formatFull(a.createdAt)}</td>
                <td data-label="状态"><RequestState row={a} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {data && <Pager pagination={data.pagination} onPage={onPage} />}
    </div>{open ? <ApplicationDialog inline key={open.id} app={open} dir={dir} onClose={() => setOpenId(null)} onChanged={async () => { await load(); await dir.reloadModels() }} /> : <aside className="material-review-placeholder"><Empty mark="↖" title="选择一条设备申请" /></aside>}</FollowingColumns>
  </>
}

// The status column holds one short stage; what needs attention about the devices (超额, 部分批准, and how
// many came back damaged or were lost) sits as tags on one line under the device list.
function RequestState({ row }) {
  return <span className={`badge badge--${REQUEST_STAGE_TONE[row.status] || 'draft'}`}>{material.requestStage(row)}</span>
}
function RequestFlags({ row }) {
  const pendingCount = row.pendingCount ?? row.items.filter(r => r.status === 'pending').length
  const hasDecided = pendingCount > 0 && pendingCount < row.items.length
  const partial = !['pending', 'rejected', 'cancelled'].includes(row.status) && !hasDecided && row.items.some(r => r.status === 'rejected' || (r.requestedQuantity && r.requestedQuantity > (r.quantity || 1)))
  const flags = [
    hasDecided && ['pending', `余 ${pendingCount} 项待审`],
    row.items.some(r => r.exceedsQuota) && ['pending', '超额'],
    partial && ['draft', '部分批准'],
    row.damagedQuantity > 0 && ['pending', `损坏 ${row.damagedQuantity}`],
    row.lostQuantity > 0 && ['rejected', `丢失 ${row.lostQuantity}`],
  ].filter(Boolean)
  return flags.length > 0 && <div className="cell-flag">{flags.map(([tone, label]) => <span key={label} className={`badge badge--${tone}`}>{label}</span>)}</div>
}

function ApplicationDialog({ app, dir, onClose, onChanged, inline = false }) {
  const compact = useCompactViewport()
  const Frame = inline && !compact ? ApprovalPanel : Modal
  const { busy, error, run } = useAction(onChanged)
  const pendingItems = app.items.filter(r => r.status === 'pending')
  const pending = pendingItems.length > 0
  const hasDecided = pending && pendingItems.length < app.items.length
  const pendingKey = pendingItems.map(r => r.id).join(',')
  const modelOf = id => dir.models.find(m => m.id === id)
  const maxGrantFor = r => Math.min(r.quantity || 1, modelOf(r.modelId)?.available ?? 0)
  // Default every pending device to 暂留 (defer) so organisers explicitly pick what to approve or reject in this round.
  const buildDeferred = () => Object.fromEntries(pendingItems.map(r => [r.id, { mode: 'defer', qty: 0 }]))
  const [decisions, setDecisions] = useState(buildDeferred)
  const lastPositiveRef = useRef({})
  useEffect(() => {
    setDecisions(buildDeferred())
  }, [app.id, pendingKey])

  const setRowMode = (r, mode) => {
    setDecisions(prev => {
      if (mode === 'approve') {
        const avail = modelOf(r.modelId)?.available ?? 0
        const asked = r.quantity || 1
        const fallback = lastPositiveRef.current[r.id] || Math.min(asked, avail > 0 ? avail : asked)
        const qty = Math.max(1, Math.min(asked, fallback))
        lastPositiveRef.current[r.id] = qty
        return { ...prev, [r.id]: { mode: 'approve', qty } }
      }
      return { ...prev, [r.id]: { mode, qty: 0 } }
    })
  }
  const setRowQty = (r, next) => {
    const asked = r.quantity || 1
    const clamped = Math.max(0, Math.min(asked, next))
    if (clamped <= 0) {
      setDecisions(prev => ({ ...prev, [r.id]: { mode: 'defer', qty: 0 } }))
      return
    }
    lastPositiveRef.current[r.id] = clamped
    setDecisions(prev => ({ ...prev, [r.id]: { mode: 'approve', qty: clamped } }))
  }
  const selectAllAvailable = () => {
    const next = {}
    for (const r of pendingItems) {
      const qty = maxGrantFor(r)
      if (qty > 0) {
        lastPositiveRef.current[r.id] = qty
        next[r.id] = { mode: 'approve', qty }
      } else {
        next[r.id] = { mode: 'defer', qty: 0 }
      }
    }
    setDecisions(next)
  }
  const deferAll = () => setDecisions(buildDeferred())

  const decOf = r => decisions[r.id] || { mode: 'defer', qty: 0 }
  const short = pending ? pendingItems.filter(r => { const d = decOf(r); return d.mode === 'approve' && d.qty > (modelOf(r.modelId)?.available ?? 0) }) : []
  const approvedKinds = pending ? pendingItems.filter(r => decOf(r).mode === 'approve' && decOf(r).qty > 0).length : 0
  const deferredKinds = pending ? pendingItems.filter(r => decOf(r).mode === 'defer').length : 0
  const rejectedKinds = pending ? pendingItems.filter(r => decOf(r).mode === 'reject').length : 0
  const granted = pending ? pendingItems.reduce((n, r) => n + (decOf(r).mode === 'approve' ? decOf(r).qty : 0), 0) : 0
  const totalAsked = pendingItems.reduce((n, r) => n + (r.quantity || 1), 0)
  const fullApproveAll = pending && deferredKinds === 0 && rejectedKinds === 0 && pendingItems.every(r => decOf(r).qty === (r.quantity || 1))
  const hasAction = approvedKinds > 0 || rejectedKinds > 0

  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const buildApproveItems = () => pendingItems.map(r => {
    const d = decOf(r)
    if (d.mode === 'approve' && d.qty > 0) return { requestId: r.id, quantity: d.qty }
    if (d.mode === 'reject') return { requestId: r.id, quantity: 0, action: 'reject' }
    return { requestId: r.id, quantity: 0 }
  })
  const primaryLabel = fullApproveAll
    ? '全部批准并预留'
    : approvedKinds > 0 && rejectedKinds > 0
      ? `提交本轮（批 ${approvedKinds} · 拒 ${rejectedKinds}）`
      : approvedKinds > 0
        ? `批准已选（${approvedKinds} 项）`
        : rejectedKinds > 0
          ? `确认拒绝已选（${rejectedKinds} 项）`
          : '请先选择本轮要处理的设备'
  const submitRound = async () => {
    const toastMsg = approvedKinds > 0 && deferredKinds > 0
      ? `已批准 ${approvedKinds} 项，其余 ${deferredKinds} 项保留待审批`
      : approvedKinds > 0
        ? '已批准并预留设备'
        : deferredKinds > 0
          ? `已拒绝 ${rejectedKinds} 项，其余 ${deferredKinds} 项保留待审批`
          : '已拒绝所选设备'
    const ok = await run('approve', () => material.approve(app.id, fullApproveAll ? undefined : buildApproveItems(), reason.trim()), toastMsg)
    if (ok && deferredKinds === 0) onClose()
  }
  const rejectAllPending = async () => {
    if (await run('reject', () => material.reject(app.id, reason.trim()), hasDecided ? '已拒绝剩余待审设备' : '已拒绝申请')) onClose()
  }

  const footerBar = pending ? (rejecting ? <>
    <button type="button" className="btn btn--ghost" disabled={!!busy} onClick={() => setRejecting(false)}>返回</button>
    <button type="button" className="btn btn--danger" disabled={!!busy} onClick={rejectAllPending}>{hasDecided ? '确认拒绝剩余待审' : '确认拒绝整单'}</button>
  </> : <>
    <button type="button" className="btn btn--danger-text lab-reject-all-btn" disabled={!!busy} onClick={() => setRejecting(true)}>{hasDecided ? '拒绝剩余待审' : '拒绝整单'}</button>
    <button type="button" className={`btn ${approvedKinds === 0 && rejectedKinds > 0 ? 'btn--danger' : 'btn--primary'}`} disabled={!!busy || short.length > 0 || !hasAction} onClick={submitRound}>{primaryLabel}</button>
  </>) : null

  return (
    <Frame wide title={`设备申请 · ${app.name}`} onClose={onClose} busy={!!busy} footer={footerBar}>
      <dl className="lab-facts">
        <div><dt>申请人</dt><dd>{app.name} <span className="mono muted small">{app.user}</span></dd></div>
        <div><dt>团队</dt><dd>{app.teamName || '未组队'}</dd></div>
        <div><dt>提交时间</dt><dd className="num">{formatFull(app.createdAt)}</dd></div>
        <div><dt>状态</dt><dd><span className={`badge badge--${REQUEST_TONE[app.status] || 'draft'}`}>{material.requestStatus(app)}</span></dd></div>
      </dl>
      <div className="lab-purpose"><span className="field__label">用途</span><p className={app.purpose ? 'prewrap' : 'muted'}>{app.purpose || '未填写'}</p></div>
      {pending && !rejecting && (
        <div className="lab-grant-bar lab-grant-bar--compact">
          <div className="lab-grant-bar__summary">
            批准 <b>{approvedKinds}</b> · 暂留 <b>{deferredKinds}</b>{rejectedKinds > 0 && <> · 拒绝 <b className="danger">{rejectedKinds}</b></>}
            <span className="muted">（共 {granted} / {totalAsked} 件）</span>
          </div>
          <div className="lab-grant-bar__links">
            <button type="button" className="link-btn" disabled={!!busy} onClick={selectAllAvailable}>全选可借</button>
            <button type="button" className="link-btn" disabled={!!busy || !hasAction} onClick={deferAll}>全部暂留</button>
          </div>
        </div>
      )}
      <div className="table-wrap">
        <table className="table lab-items table--stack">
          <thead><tr><th>设备</th><th className="num">数量</th><th className="num">提交时配额</th>{pending ? <><th className="num">当前可借</th><th className="num">本轮处理</th></> : <th>进度</th>}</tr></thead>
          <tbody>
            {app.items.map(r => {
              const rowPending = r.status === 'pending'
              const m = modelOf(r.modelId), avail = m?.available ?? 0
              const asked = r.quantity || 1
              const d = rowPending ? decOf(r) : { mode: 'done', qty: 0 }
              const lacking = rowPending && d.mode === 'approve' && d.qty > avail
              const rowClass = !rowPending ? undefined : d.mode === 'approve' ? 'is-approved-pick' : d.mode === 'reject' ? 'is-rejected-pick' : 'is-deferred-pick'
              return (
                <tr key={r.id} className={rowClass}>
                  <td className="wrap">
                    <b>{dir.model(r.modelId)}</b>
                    {!rowPending && <span className={`badge badge--${REQUEST_TONE[r.status] || 'draft'} lab-flag`}>{material.requestStatus(r)}</span>}
                    {m?.accessories && <div className="muted small">附件：{m.accessories}</div>}
                    {r.exceedsQuota && <div className="lab-quota-note">超额理由：{r.excessReason}</div>}
                  </td>
                  <td className="num" data-label="申请数量">{asked}{r.requestedQuantity > asked && <div className="muted small">申请 {r.requestedQuantity}</div>}</td>
                  <td className="num" data-label="提交时配额">{r.requestLimit ?? '—'}{r.quotaScope && <div className="muted small">{r.quotaScope === 'team' ? '每队' : '临时个人'} · 已占用 {r.quotaUsed || 0}</div>}</td>
                  {pending ? (rowPending ? <>
                    <td data-label="当前可借" className={`num${lacking || avail === 0 ? ' danger' : ''}`}>{m?.available ?? '—'}</td>
                    <td className="num" data-label="本轮处理">
                      <div className="lab-decision-cell">
                        <div className="lab-seg" role="group" aria-label={`${dir.model(r.modelId)} 处理方式`}>
                          <button type="button" className={`lab-seg__btn${d.mode === 'approve' ? ' is-approve' : ''}`} aria-pressed={d.mode === 'approve'} disabled={rejecting || (avail === 0 && d.mode !== 'approve')} onClick={() => setRowMode(r, 'approve')}>批准</button>
                          <button type="button" className={`lab-seg__btn${d.mode === 'defer' ? ' is-defer' : ''}`} aria-pressed={d.mode === 'defer'} disabled={rejecting} onClick={() => setRowMode(r, 'defer')}>暂留</button>
                          <button type="button" className={`lab-seg__btn${d.mode === 'reject' ? ' is-reject' : ''}`} aria-pressed={d.mode === 'reject'} disabled={rejecting} onClick={() => setRowMode(r, 'reject')}>拒绝</button>
                        </div>
                        {d.mode === 'approve' && asked > 1 && (
                          <div className="lab-stepper">
                            <button type="button" className="lab-stepper__btn" aria-label={`减少 ${dir.model(r.modelId)} 批准数量`} disabled={rejecting || d.qty <= 1} onClick={() => setRowQty(r, d.qty - 1)}>−</button>
                            <input className="input lab-stepper__input" type="number" min={1} max={asked} aria-label={`${dir.model(r.modelId)} 批准数量`} value={d.qty} disabled={rejecting} onChange={e => { const v = e.target.valueAsNumber; setRowQty(r, Number.isInteger(v) ? v : 1) }} />
                            <button type="button" className="lab-stepper__btn" aria-label={`增加 ${dir.model(r.modelId)} 批准数量`} disabled={rejecting || d.qty >= Math.min(asked, avail || asked)} onClick={() => setRowQty(r, d.qty + 1)}>+</button>
                          </div>
                        )}
                      </div>
                    </td>
                  </> : <>
                    <td className="num muted" data-label="当前可借">—</td>
                    <td className="small" data-label="进度">{['rejected', 'cancelled'].includes(r.status) ? <>{material.requestStatus(r)}{r.rejectReason && <div className="muted">{r.rejectReason}</div>}</> : <>{material.requestProgress(r)}{r.rejectReason && <div className="muted">{r.rejectReason}</div>}</>}</td>
                  </>) : <td className="small" data-label="进度">{['rejected', 'cancelled'].includes(r.status) ? <>{material.requestStatus(r)}{r.rejectReason && <div className="muted">{r.rejectReason}</div>}</> : <>{material.requestProgress(r)}{r.rejectReason && <div className="muted">{r.rejectReason}</div>}</>}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {short.length > 0 && <Alert tone="warn" title="可借余量不足">{short.map(r => dir.model(r.modelId)).join('、')}</Alert>}
      {rejecting && (
        <div className="lab-reason-box">
          <Field label="拒绝原因（选填，选手可见）" count={reason.length} max={500}><textarea className="textarea" rows={2} maxLength={500} value={reason} autoFocus onChange={e => setReason(e.target.value)} /></Field>
        </div>
      )}
      {pending && !rejecting && (
        <details className="lab-reason-details">
          <summary>添加备注 / 说明（选填，选手可见）{reason.trim() ? ' · 已填写' : ''}</summary>
          <div className="lab-reason-box">
            <div className="lab-reason-presets" role="group" aria-label="快捷备注">
              <span className="small muted">快捷填入：</span>
              {PARTIAL_REASONS.map(text => <button key={text} type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => setReason(text)}>{text}</button>)}
            </div>
            <Field label="备注 / 说明（选填，选手可见）" count={reason.length} max={500}><textarea className="textarea" rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></Field>
          </div>
        </details>
      )}
      {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
    </Frame>
  )
}

function Assets({ dir, page, params, update, onPage, manager, lending = false, reservations = false }) {
  const filters = reservations ? [['reserved', '已预留'], ['available', '可预留']] : lending ? LENDING_FILTERS : ASSET_FILTERS
  const defaultState = reservations ? 'reserved' : lending ? 'lending' : 'inUse'
  const raw = params.get('state') === 'all' ? '' : params.get('state')
  const state = filters.some(([value]) => value === raw) ? raw : defaultState
  const q = params.get('q') || ''
  const search = useCallback(value => update({ q: value, page: '' }), [update])
  const setState = value => update({ state: value === defaultState ? '' : value || 'all', page: '' })
  const [dialog, setDialog] = useState(null)
  // At the lending desk a person's name also lists their teammates' devices (?team=1).
  const scope = lending ? { team: '1' } : {}
  const { data, error, load } = usePaged('assets', page, { state, q, ...scope }, !!dialog)
  const counts = useListCounts('assets', Object.fromEntries(filters.map(([value]) => [value, { state: value, q, ...scope }])), data)
  const { busy, error: actionError, run } = useAction(async () => { await load(); await dir.reloadModels() })
  const [label, setLabel] = useState(null)
  const done = async (fn, message) => { if (await run(dialog.kind, fn, message)) setDialog(null) }
  const toast = useToast()
  // 按人归还: tick loaned rows (or all on the page) and register them in one go, no codes needed.
  const [picked, setPicked] = useState(() => new Map())
  useEffect(() => { setPicked(new Map()) }, [state, q, page])
  const loanedRows = lending && data ? data.items.filter(a => a.state === 'loaned') : []
  const allPicked = loanedRows.length > 0 && loanedRows.every(a => picked.has(a.id))
  const toggle = a => setPicked(m => { const n = new Map(m); n.has(a.id) ? n.delete(a.id) : n.set(a.id, a); return n })
  const toggleAll = () => setPicked(allPicked ? new Map() : new Map(loanedRows.map(a => [a.id, a])))
  const holders = [...new Set(loanedRows.map(a => a.holder))]
  return <>
    {actionError && !dialog && <div className="card-pad"><Alert tone="danger" title="操作没有完成">{errorMessage(actionError)}</Alert></div>}
    {/* 扫码办理 handles the desk; the row buttons keep single checkout and return (e.g. a lost device). */}
    {lending && <BatchLending dir={dir} onChanged={() => { load(); dir.reloadModels().catch(() => {}) }} />}
    <div className="toolbar material-toolbar">
      <div className="tabs" role="tablist" aria-label={lending ? '借还状态' : '设备状态'}>
        {filters.map(([value, label]) => <button key={value || 'all'} type="button" role="tab" aria-selected={state === value} onClick={() => setState(value)}>{label}{counts[value] !== undefined && <em>{counts[value]}</em>}</button>)}
      </div>
      <span className="toolbar__spacer" />
      <SearchBox value={q} onChange={search} placeholder={lending ? '搜索姓名、队名或设备编号' : '搜索设备'} />
      {!lending && manager && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDialog({ kind: 'labels' })}>打印标签</button>}
    </div>
    {lending && loanedRows.length > 0 && (
      <div className="manual-return-bar" role="region" aria-label="按人归还">
        <span className="manual-return-bar__text">
          {q ? <>本页 <b>{loanedRows.length}</b> 件待归还{holders.length > 1 ? `（${holders.length} 位借用人）` : holders[0] ? `（${dir.person(holders[0])}）` : ''}</> : <>搜索姓名或队名，可勾选该人或全队在借设备直接登记归还，无需扫码</>}
          {picked.size > 0 && <> · 已选 <b>{picked.size}</b> 件</>}
        </span>
        <span className="toolbar__spacer" />
        <button type="button" className="btn btn--ghost btn--sm" onClick={toggleAll}>{allPicked ? '取消全选' : `全选待归还（${loanedRows.length}）`}</button>
        <button type="button" className="btn btn--primary btn--sm" disabled={!picked.size} onClick={() => setDialog({ kind: 'bulkReturn', assets: [...picked.values()] })}>登记归还{picked.size ? `（${picked.size} 件）` : ''}</button>
      </div>
    )}
    {ListState({ error, data, onRetry: load, empty: q ? '没有符合条件的设备。' : lending ? { reserved: '暂无待领取设备。', loaned: '暂无待归还设备。' }[state] || '暂无借还中的设备。' : '暂无设备。' }) || (
      <div className="table-wrap">
        <table className="table table--fixed table--stack material-assets-table">
          <colgroup>{lending && <col style={{ width: 44 }} />}<col style={{ width: 140 }} /><col style={{ width: 170 }} /><col style={{ width: 120 }} /><col style={{ width: 145 }} /><col style={{ width: 165 }} /><col style={{ width: 170 }} /><col style={{ width: 220 }} /></colgroup>
          <thead><tr>{lending && <th className="manual-return-check"><input type="checkbox" aria-label="全选本页待归还设备" checked={allPicked} disabled={!loanedRows.length} onChange={toggleAll} /></th>}<th>编号</th><th>型号</th><th>状态</th><th>领取人</th><th>时间</th><th>备注</th><th>操作</th></tr></thead>
          <tbody>
            {data.items.map(a => (
              <tr key={a.id} className={picked.has(a.id) ? 'is-selected' : undefined}>
                {lending && <td className="manual-return-check" data-label="选择">{a.state === 'loaned' && <input type="checkbox" aria-label={`选择 ${a.code}`} checked={picked.has(a.id)} onChange={() => toggle(a)} />}</td>}
                <td className="num" title={a.code} data-label="编号">{a.code}</td>
                <td className="wrap" data-label="型号" title={dir.model(a.modelId)}>{dir.model(a.modelId)}</td>
                <td data-label="状态"><span className={`badge badge--${STATE_TONE[a.state] || 'draft'}`}>{material.ASSET_STATE[a.state] || a.state}</span></td>
                <td className="person wrap" data-label="领取人" title={a.holder ? dir.person(a.holder) : undefined}>{a.holder ? <><b>{dir.person(a.holder)}</b><span>{dir.team(a.holder) || '未组队'}</span></> : '—'}</td>
                <td className="small" data-label="时间"><AssetTime asset={a} /></td>
                <td className="wrap clip small" data-label="备注">{a.note || '—'}</td>
                <td className="actions actions--start" data-label="操作"><div className="material-actions">
                  <button type="button" className="btn btn--quiet btn--sm" onClick={() => setLabel(a)}>标签</button>
                  {!lending && a.state === 'available' && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { dir.reload().catch(() => {}); setDialog({ kind: 'reserve', asset: a }) }}>预留</button>}
                  {!lending && manager && a.state === 'available' && <button type="button" className="btn btn--quiet btn--sm" onClick={() => setDialog({ kind: 'mark', asset: a })}>标记状态</button>}
                  {lending && a.state === 'reserved' && <>
                    <ActionButton hideReason className="btn btn--quiet btn--sm" reason={manager ? '' : '仅硬件管理员可释放预留'} onClick={() => setDialog({ kind: 'release', asset: a })}>释放</ActionButton>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDialog({ kind: 'checkout', asset: a, code: a.code })}>无标借出</button>
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => setDialog({ kind: 'checkout', asset: a })}>借出</button>
                  </>}
                  {lending && a.state === 'loaned' && <button type="button" className="btn btn--primary btn--sm" onClick={() => setDialog({ kind: 'return', asset: a })}>归还</button>}
                  {!lending && ['maintenance', 'lost'].includes(a.state) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDialog({ kind: 'restore', asset: a })}>复检入库</button>}
                  {!lending && ['reserved', 'loaned'].includes(a.state) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => update({ tab: 'lending', state: a.state, q: a.code, page: '' })}>办理借还</button>}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {data && <Pager pagination={data.pagination} onPage={onPage} />}
    {label && <Modal title={<span style={{ display: 'block', textAlign: 'center' }}>设备标签 · {label.code}</span>} onClose={() => setLabel(null)}><AssetLabelPreview asset={label} name={dir.model(label.modelId)} /></Modal>}
    {dialog?.kind === 'reserve' && <ReserveDialog asset={dialog.asset} dir={dir} busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={(user, note) => done(() => material.reserve(dialog.asset, user, note), '设备已预留')} />}
    {dialog?.kind === 'release' && <NoteDialog title={`释放 ${dialog.asset.code}？`} label="释放" busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={note => done(() => material.release(dialog.asset, note), '设备已释放')} />}
    {dialog?.kind === 'mark' && <MarkDialog asset={dialog.asset} dir={dir} busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={(state, note) => done(() => material.markAsset(dialog.asset, state, note), `已标记为${material.ASSET_STATE[state]}`)} />}
    {dialog?.kind === 'labels' && <LabelsDialog dir={dir} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'restore' && <NoteDialog title={`复检 ${dialog.asset.code}？`} label="复检入库" busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={note => done(() => material.restore(dialog.asset, note), '设备已复检入库')} />}
    {dialog?.kind === 'checkout' && <CheckoutDialog asset={dialog.asset} scannedCode={dialog.code} dir={dir} busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={(targetAsset, assetCode, participantCode) => done(() => material.checkout(targetAsset, assetCode, participantCode), '设备已借出')} />}
    {dialog?.kind === 'bulkReturn' && <BulkReturnDialog assets={dialog.assets} dir={dir} onCancel={() => setDialog(null)} onSettled={async returned => { setPicked(new Map()); setDialog(null); await load(); dir.reloadModels().catch(() => {}); if (returned) toast(`已登记归还 ${returned} 件`) }} />}
    {dialog?.kind === 'return' && <ReturnDialog asset={dialog.asset} dir={dir} busy={!!busy} error={actionError} onCancel={() => setDialog(null)} onDone={(condition, note, participantCode) => done(() => material.returnAsset(dialog.asset, condition, note, participantCode), '归还已登记')} />}
  </>
}

function NoteDialog({ title, label, busy, error, onCancel, onDone }) {
  const [note, setNote] = useState('')
  return (
    <ConfirmDialog open title={title} confirmLabel={label} busy={busy} confirmDisabled={!note.trim()} onConfirm={() => onDone(note.trim())} onCancel={onCancel}>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      <Field label="说明" required count={note.length} max={500}><textarea className="textarea" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
    </ConfirmDialog>
  )
}

// 标记: an idle device found faulty, missing or worn out goes straight to that state.
const MARKS = [['maintenance', '维修中'], ['lost', '丢失'], ['retired', '退役']]
function MarkDialog({ asset, dir, busy, error, onCancel, onDone }) {
  const [state, setState] = useState('maintenance')
  const [note, setNote] = useState('')
  return (
    <ConfirmDialog open title={`标记 ${asset.code}`} confirmLabel={`标记为${MARKS.find(([k]) => k === state)[1]}`} tone={state === 'maintenance' ? 'primary' : 'danger'} busy={busy} confirmDisabled={!note.trim()} onConfirm={() => onDone(state, note.trim())} onCancel={onCancel}>
      <p>{dir.model(asset.modelId)}</p>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      <div className="row" role="radiogroup" aria-label="设备状态">
        {MARKS.map(([k, l]) => <label key={k} className="check"><input type="radio" name="mark-state" checked={state === k} onChange={() => setState(k)} /><span>{l}</span></label>)}
      </div>
      <Field label="说明" required count={note.length} max={500}><textarea className="textarea" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
    </ConfirmDialog>
  )
}

// 打印标签: choose a model, then its labels open on their own printable page.
function LabelsDialog({ dir, onClose }) {
  const [model, setModel] = useState('')
  const navigate = useNavigate()
  const models = dir.models.filter(m => !m.archived)
  return (
    <Modal title="打印设备标签" onClose={onClose} actions={<button type="button" className="btn btn--primary" disabled={!model} onClick={() => navigate(`/admin/materials/labels?model=${model}`)}>打开标签页</button>}>
      <Field label="型号" required>
        <select className="select" value={model} onChange={e => setModel(e.target.value)}>
          <option value="">请选择</option>
          {models.map(m => <option key={m.id} value={m.id}>{m.name}（在库 {stockTotal(m)}）</option>)}
        </select>
      </Field>
    </Modal>
  )
}

function ReserveDialog({ asset, dir, busy, error, onCancel, onDone }) {
  const [user, setUser] = useState('')
  const [note, setNote] = useState('')
  const [find, setFind] = useState('')
  // Only someone who can collect it: checkout requires a confirmed participant. The list is
  // re-read when the dialog opens and narrowed by name or team as you type.
  const needle = find.trim().toLowerCase()
  const people = dir.people.filter(p => ['confirmed', 'checkedIn'].includes(p.status) && (!needle || [personName(p.name), p.teamName].some(v => (v || '').toLowerCase().includes(needle))))
  return (
    <ConfirmDialog open title={`预留 ${asset.code}`} confirmLabel="预留" busy={busy} confirmDisabled={!user || !note.trim()} onConfirm={() => onDone(user, note.trim())} onCancel={onCancel}>
      <p>{dir.model(asset.modelId)}</p>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      <Field label="领取人" required hint={`${people.length} 位可选`}>
        <input className="input" type="search" value={find} maxLength={50} placeholder="按姓名或团队筛选" aria-label="筛选领取人" onChange={e => setFind(e.target.value)} />
        <select className="select" value={user} aria-label="领取人" onChange={e => setUser(e.target.value)}>
          <option value="">请选择</option>
          {people.map(p => <option key={p.id} value={p.id}>{personName(p.name)} · {p.teamName || '未组队'}</option>)}
        </select>
      </Field>
      <Field label="说明" required count={note.length} max={500}><textarea className="textarea" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
    </ConfirmDialog>
  )
}

// Look up a personal code with POST /scan so the organiser can compare name and face.
function useScannedPerson() {
  const [person, setPerson] = useState(null)
  const [error, setError] = useState(null)
  const seqRef = useRef(0)
  const reset = useCallback(() => {
    seqRef.current++
    setPerson(null)
    setError(null)
  }, [])
  const lookup = useCallback(async code => {
    const seq = ++seqRef.current
    setPerson(null); setError(null)
    if (!code) return
    try {
      const r = await material.scan(code)
      if (seq !== seqRef.current) return
      if (r.type !== 'participant') throw Object.assign(new Error('这是设备码，请扫描选手的个人码'), { code: 'WRONG_CODE' })
      setPerson(r)
    } catch (e) {
      if (seq === seqRef.current) setError(e)
    }
  }, [])
  return { person, error, lookup, reset }
}

function sameAssetTeam(person, asset) {
  if (!person) return false
  if (asset.quotaTeamId && person.teamId) return String(asset.quotaTeamId) === String(person.teamId)
  return (person.teamMembers || []).includes(asset.holder)
}

function CheckoutDialog({ asset, scannedCode = '', dir, busy, error, onCancel, onDone }) {
  const [assetCode, setAssetCode] = useState(scannedCode)
  const [resolvedAsset, setResolvedAsset] = useState(null)
  const [assetLookupError, setAssetLookupError] = useState(null)
  const [participantCode, setParticipantCode] = useState('')
  const [checked, setChecked] = useState(false)
  const scanned = useScannedPerson()
  const lookupSeqRef = useRef(0)
  const lookupCodeRef = useRef('')
  const lookupTimer = useRef(null)
  const exactMatch = !!assetCode.trim() && [asset.qr, asset.code, asset.barcode].includes(assetCode.trim())
  const lookupAsset = useCallback(async code => {
    const trimmed = (code || '').trim()
    clearTimeout(lookupTimer.current)
    if (!trimmed || [asset.qr, asset.code, asset.barcode].includes(trimmed) || lookupCodeRef.current === trimmed) return
    lookupCodeRef.current = trimmed
    const seq = ++lookupSeqRef.current
    try {
      const r = await material.scan(trimmed)
      if (lookupSeqRef.current !== seq) return
      if (r.type !== 'asset') {
        setAssetLookupError('这是个人码，请扫描设备标签上的设备码')
      } else if (typeof r.holder === 'string' && r.holder.startsWith('internal-custody:')) {
        setAssetLookupError('该设备为内部领用托管，不可借出')
      } else if (r.modelId !== asset.modelId) {
        setAssetLookupError(`扫描的是「${dir.model(r.modelId)}」，与待借型号「${dir.model(asset.modelId)}」不符`)
      } else if (!['available', 'reserved'].includes(r.state)) {
        setAssetLookupError(`该设备当前状态为「${material.ASSET_STATE[r.state] || r.state}」，不可借出`)
      } else {
        setResolvedAsset(r)
      }
    } catch (e) {
      if (lookupSeqRef.current !== seq) return
      lookupCodeRef.current = ''
      setAssetLookupError(errorMessage(e))
    }
  }, [asset, dir])
  useEffect(() => {
    if (assetCode.trim() && !exactMatch) lookupTimer.current = setTimeout(() => lookupAsset(assetCode), 280)
    return () => clearTimeout(lookupTimer.current)
  }, [assetCode, exactMatch, lookupAsset])

  function changeAssetCode(code) {
    clearTimeout(lookupTimer.current)
    lookupSeqRef.current++
    lookupCodeRef.current = ''
    setResolvedAsset(null)
    setAssetLookupError(null)
    setAssetCode(code)
  }
  const targetAsset = exactMatch ? asset : resolvedAsset
  const assetOk = !!targetAsset
  const sameTeam = sameAssetTeam(scanned.person, asset)
  const personOk = !!scanned.person && scanned.person.eligible !== false && (scanned.person.user === asset.holder || sameTeam)
  const statusDetail = scanned.person
    ? (scanned.person.eligible === false
      ? '该选手尚未确认参赛资格，不能借出。'
      : scanned.person.user === asset.holder
        ? '与预留领取人一致'
        : sameTeam
          ? `同队成员代领（原预留人：${dir.person(asset.holder)}）`
          : '不是预留的领取人或同队成员，不能借出。')
    : ''
  return (
    <ConfirmDialog open title={`借出 · ${dir.model(asset.modelId)}`} confirmLabel="确认借出" busy={busy} confirmDisabled={!assetOk || !personOk || !checked} onConfirm={() => onDone(targetAsset, assetCode.trim(), scanned.person?.visit || participantCode)} onCancel={onCancel}>
      <p>预留给 <b>{dir.person(asset.holder)}</b>（预留槽位 <span className="mono">{asset.code}</span>，可扫任意同型号标签）</p>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      <CodeInput acceptBarcode placeholder="" label="设备码" value={assetCode} onChange={changeAssetCode} onEnter={lookupAsset} autoFocus primary={!assetOk} />
      {!exactMatch && !resolvedAsset && (
        <div className="checkout-nolabel-bar">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => changeAssetCode(asset.code)}>
            无标签免扫（直接使用预留号 {asset.code}）
          </button>
        </div>
      )}
      {assetLookupError && <span className="field__error">{assetLookupError}</span>}
      {exactMatch && <Alert tone="ok" title={`已填入预留编号 ${asset.code}`}>实物无标签时无需扫码，继续扫下方选手个人码即可借出。</Alert>}
      {resolvedAsset && !exactMatch && <Alert tone="ok" title={`已匹配同型号设备 ${resolvedAsset.code}`}>确认后将借出该台设备，并与原预留槽位 {asset.code} 自动对调。</Alert>}
      <CodeInput placeholder="" label="选手个人码" value={participantCode} onChange={v => { setParticipantCode(v); scanned.reset() }} onEnter={scanned.lookup} primary={assetOk && !personOk} />
      {scanned.error && <Alert tone="danger">{scanned.error.code === 'WRONG_CODE' ? scanned.error.message : errorMessage(scanned.error)}</Alert>}
      {scanned.person && <Alert tone={personOk ? 'ok' : 'danger'} title={personName(scanned.person.name)}>{statusDetail}</Alert>}
      <label className="check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /><span>已当面核对设备和附件{dir.models.find(m => m.id === asset.modelId)?.accessories ? `（${dir.models.find(m => m.id === asset.modelId).accessories}）` : ''}</span></label>
    </ConfirmDialog>
  )
}

function ReturnDialog({ asset, dir, busy, error, onCancel, onDone }) {
  const [condition, setCondition] = useState('normal')
  const [note, setNote] = useState('')
  const [participantCode, setParticipantCode] = useState('')
  const [checked, setChecked] = useState(false)
  const scanned = useScannedPerson()
  const needNote = condition !== 'normal'
  const hasCode = !!participantCode.trim() || !!scanned.person || !!scanned.error
  const sameTeam = sameAssetTeam(scanned.person, asset)
  const personOk = !hasCode || (!!scanned.person && scanned.person.eligible !== false && (scanned.person.user === asset.holder || sameTeam))
  const statusDetail = scanned.person
    ? (scanned.person.eligible === false
      ? '该选手尚未确认参赛资格，不能代还。'
      : scanned.person.user === asset.holder
        ? '与借用人一致'
        : sameTeam
          ? `同队成员代还（原借用人：${dir.person(asset.holder)}）`
          : '不是借用人或同队成员，不能代还。')
    : ''
  return (
    <ConfirmDialog open title={`归还 ${asset.code}`} confirmLabel="登记归还" busy={busy} confirmDisabled={!checked || !personOk || (needNote && !note.trim())} onConfirm={() => onDone(condition, note.trim(), scanned.person?.visit || (participantCode.trim() || undefined))} onCancel={onCancel}>
      <p>{dir.model(asset.modelId)} · 借用人 {dir.person(asset.holder)}</p>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      <CodeInput placeholder="选填：扫码核验本人/同队代还；留空为服务台收回" label="归还人个人码（选填）" value={participantCode} onChange={v => { setParticipantCode(v); scanned.reset() }} onEnter={scanned.lookup} />
      {scanned.error && <Alert tone="danger">{scanned.error.code === 'WRONG_CODE' ? scanned.error.message : errorMessage(scanned.error)}</Alert>}
      {scanned.person && <Alert tone={personOk ? 'ok' : 'danger'} title={personName(scanned.person.name)}>{statusDetail}</Alert>}
      <div className="row" role="radiogroup" aria-label="归还结果">
        {[['normal', '完好'], ['damaged', '损坏（送修）'], ['lost', '丢失']].map(([k, l]) => (
          <label key={k} className="check"><input type="radio" name="condition" checked={condition === k} onChange={() => setCondition(k)} /><span>{l}</span></label>
        ))}
      </div>
      <Field label="说明" required={needNote} count={note.length} max={500}><textarea className="textarea" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /><span>已完成归还验收（设备和附件）</span></label>
    </ConfirmDialog>
  )
}

// 按人归还: the desk ticks devices found by name and registers them one by one through the
// single return (no personal or device code). Each device is its own transaction, so a failure
// (e.g. someone else already returned it) is shown on that row and the rest still go through.
const CONDITIONS = [['normal', '完好'], ['damaged', '损坏（送修）'], ['lost', '丢失']]
function BulkReturnDialog({ assets, dir, onCancel, onSettled }) {
  const [rows, setRows] = useState(() => assets.map(a => ({ asset: a, condition: 'normal', note: '', status: 'idle', error: '' })))
  const [checked, setChecked] = useState(false)
  const [running, setRunning] = useState(false)
  const returned = useRef(0)
  const patch = (id, change) => setRows(rs => rs.map(r => (r.asset.id === id ? { ...r, ...change } : r)))
  const todo = rows.filter(r => r.status !== 'done')
  const failed = rows.filter(r => r.status === 'failed')
  const needNote = todo.some(r => r.condition !== 'normal' && !r.note.trim())
  const holders = [...new Set(assets.map(a => a.holder))]
  async function submit() {
    if (running || !todo.length) return
    setRunning(true)
    let fails = 0
    for (const r of todo) {
      patch(r.asset.id, { status: 'running', error: '' })
      try {
        await material.returnAsset(r.asset, r.condition, r.note.trim())
        returned.current++
        patch(r.asset.id, { status: 'done' })
      } catch (e) {
        fails++
        patch(r.asset.id, { status: 'failed', error: errorMessage(e) })
      }
    }
    setRunning(false)
    if (!fails) onSettled(returned.current)
  }
  const close = () => (returned.current ? onSettled(returned.current) : onCancel())
  return (
    <Modal wide title={`登记归还 · ${assets.length} 件`} onClose={running ? () => {} : close} busy={running} actions={<>
      <button type="button" className="btn btn--ghost" disabled={running} onClick={close}>{returned.current ? '完成' : '取消'}</button>
      <button type="button" className="btn btn--primary" disabled={running || !todo.length || !checked || needNote} onClick={submit}>{running ? '登记中…' : failed.length ? `重试剩余 ${todo.length} 件` : `确认归还 ${todo.length} 件`}</button>
    </>}>
      <p>借用人：{holders.map(h => `${dir.person(h)}${dir.team(h) ? `（${dir.team(h)}）` : ''}`).join('、')}</p>
      {failed.length > 0 && <Alert tone="danger" title={`${failed.length} 件未登记成功`}>其余已归还。可修正后重试，或关闭后刷新列表确认状态。</Alert>}
      <ul className="batch-queue manual-return-list">
        {rows.map(r => (
          <li key={r.asset.id} className={r.status === 'failed' ? 'is-invalid' : undefined}>
            <div className="batch-queue__main">
              <b className="mono">{r.asset.code}</b>
              <span className="wrap">{dir.model(r.asset.modelId)}</span>
              <span className="muted small">{dir.person(r.asset.holder)}</span>
              {r.status === 'done' && <span className="badge badge--ok">已归还</span>}
              {r.status === 'running' && <span className="badge badge--pending">登记中</span>}
              {r.status === 'failed' && <span className="field__error">{r.error}</span>}
            </div>
            {r.status !== 'done' && (
              <div className="batch-queue__controls">
                <div className="row batch-queue__condition" role="radiogroup" aria-label={`${r.asset.code} 归还结果`}>
                  {CONDITIONS.map(([value, text]) => <label key={value} className="check"><input type="radio" name={`bulk-condition-${r.asset.id}`} checked={r.condition === value} disabled={running} onChange={() => patch(r.asset.id, { condition: value })} /><span>{text}</span></label>)}
                </div>
                {r.condition !== 'normal' && <input className="input" value={r.note} maxLength={500} placeholder="说明损坏或丢失情况（必填）" aria-label={`${r.asset.code} 归还说明`} disabled={running} onChange={e => patch(r.asset.id, { note: e.target.value })} />}
              </div>
            )}
          </li>
        ))}
      </ul>
      {needNote && <p className="field__error">有损坏或丢失的设备需要填写说明。</p>}
      <label className="check"><input type="checkbox" checked={checked} disabled={running} onChange={e => setChecked(e.target.checked)} /><span>已当面完成以上设备和附件的归还验收</span></label>
    </Modal>
  )
}

// Models: 名称 + 型号. The row opens the editor; 入库 and 下架 live there.
const EMPTY_MODEL = { title: '', variant: '', accessories: '', displayCapacity: 10, description: '', category: material.CATEGORIES[0], requestLimit: 1 }
const stockTotal = m => Object.entries(m.stock || {}).filter(([k]) => k !== 'retired').reduce((n, [, v]) => n + v, 0)
function Models({ dir, params, update }) {
  const filter = MODEL_FILTERS.some(([k]) => k === params.get('state')) ? params.get('state') : ''
  const [editing, setEditing] = useState(null)
  // Search (name, model, accessories, notes) and 分类 narrow the list; the tab counts follow them.
  const q = (params.get('q') || '').trim().toLowerCase(), category = material.CATEGORIES.includes(params.get('category')) ? params.get('category') : ''
  const matches = dir.models.filter(m => (!category || m.category === category) && (!q || [m.name, m.variant, m.accessories, m.description].some(v => (v || '').toLowerCase().includes(q))))
  const counts = { '': matches.length, listed: matches.filter(m => !m.archived).length, archived: matches.filter(m => m.archived).length }
  const rows = filter === '' ? [...matches.filter(m => !m.archived), ...matches.filter(m => m.archived)] : matches.filter(m => !!m.archived === (filter === 'archived'))
  const current = editing && editing !== 'new' ? dir.models.find(m => m.id === editing) : null
  return <>
    <div className="toolbar">
      <div className="tabs" role="tablist" aria-label="型号状态">
        {MODEL_FILTERS.map(([value, label]) => <button key={value || 'all'} type="button" role="tab" aria-selected={filter === value} onClick={() => update({ state: value })}>{label}<em>{counts[value]}</em></button>)}
      </div>
      <span className="toolbar__spacer" />
      <select className="select" aria-label="设备分类" value={category} onChange={e => update({ category: e.target.value })}><option value="">全部分类</option>{material.CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
      <SearchBox value={params.get('q') || ''} onChange={value => update({ q: value })} placeholder="搜索型号或附件" />
      <button type="button" className="btn btn--primary btn--sm" onClick={() => setEditing('new')}>新建型号</button>
    </div>
    {!rows.length ? <Empty mark="0">{q || category ? '没有符合条件的型号。' : filter === 'archived' ? '没有已下架的型号。' : dir.models.length ? '没有在架的型号。' : '还没有型号。'}</Empty> : (
      <div className="table-wrap">
        <table className="table table--stack table--fixed">
          <colgroup><col style={{ width: 260 }} /><col style={{ width: 130 }} /><col /><col style={{ width: 190 }} /><col style={{ width: 120 }} /><col style={{ width: 130 }} /></colgroup>
          <thead><tr><th>型号</th><th>分类</th><th>说明</th><th>库存</th><th>队伍配额</th><th>状态</th></tr></thead>
          <tbody>
            {rows.map(m => (
              <tr key={m.id} className={`row-open${m.archived ? ' is-muted' : ''}`} onClick={() => setEditing(m.id)}>
                <td className="person" data-label="型号"><button type="button" className="row-open__btn" aria-label={`编辑 ${m.name}`}><b>{m.name}</b></button><span title={m.accessories}>{m.accessories ? `附件：${m.accessories}` : '无附件'}</span></td>
                <td data-label="分类">{m.category}</td>
                <td className="clip" title={m.description} data-label="说明">{m.description || '—'}</td>
                <td className="person" data-label="库存"><b className="num">{m.available} 可借</b><span>在库 {stockTotal(m)}</span></td>
                <td className="num" data-label="队伍配额">{m.requestLimit} 件/队</td>
                <td data-label="状态">{m.archived ? <span className="badge badge--draft">已下架</span> : <span className="badge badge--confirmed">在架</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {editing && (editing === 'new' || current) && <ModelDialog model={current} dir={dir} onClose={() => setEditing(null)} onCreated={id => setEditing(id)} />}
  </>
}

function ModelDialog({ model, dir, onClose, onCreated }) {
  const navigate = useNavigate()
  const { busy, error, setError, run } = useAction(dir.reloadModels)
  const fromModel = m => ({ title: m.title ?? m.name, variant: m.variant || '', accessories: m.accessories || '', displayCapacity: m.displayCapacity ?? 10, description: m.description || '', category: m.category, requestLimit: m.requestLimit })
  const [form, setForm] = useState(() => (model ? fromModel(model) : EMPTY_MODEL))
  const [confirm, setConfirm] = useState(null)
  const [batch, setBatch] = useState({ prefix: '', quantity: 1 })
  // Reload the form only when the saved model changes, not on every poll.
  useEffect(() => { if (model) setForm(fromModel(model)) }, [model?.version])
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.type === 'number' ? e.target.valueAsNumber || 0 : e.target.value }))
  const valid = form.title.trim() && Number.isInteger(form.displayCapacity) && form.displayCapacity >= 1 && form.displayCapacity <= 10000 && Number.isInteger(form.requestLimit) && form.requestLimit >= 1 && form.requestLimit <= 50
  const clean = { title: form.title.trim(), variant: form.variant.trim(), accessories: form.accessories.trim(), displayCapacity: form.displayCapacity, description: form.description.trim() }
  const changed = !model || JSON.stringify({ ...clean, category: form.category, requestLimit: form.requestLimit }) !== JSON.stringify(fromModel(model))
  async function save() {
    let created
    if (model) return await run('save', () => material.updateModel(model, { ...clean, category: form.category, requestLimit: form.requestLimit }), '型号已保存')
    else if (await run('create', async () => { created = await material.createModel({ ...clean, category: form.category, requestLimit: form.requestLimit }) }, '型号已创建')) { onCreated(created.id); return true }
    return false
  }
  const prefixOk = /^[A-Za-z0-9_-]{1,30}$/.test(batch.prefix) && Number.isInteger(batch.quantity) && batch.quantity >= 1 && batch.quantity <= 100
  const stock = model?.stock || {}
  return <>
    <Modal wide title={model ? `型号 · ${model.name}` : '新建型号'} onClose={onClose} busy={!!busy} dirty={JSON.stringify(form) !== JSON.stringify(model ? fromModel(model) : EMPTY_MODEL)} onSave={save} saveDisabled={!valid} actions={<>
      {model && <button type="button" className="btn btn--quiet" disabled={!!busy} onClick={() => { setError(null); setConfirm(model.archived ? 'relist' : 'delist') }}>{model.archived ? '恢复上架' : '下架'}</button>}
      {model && <button type="button" className="btn btn--ghost" disabled={!!busy || model.archived} onClick={() => { setError(null); setBatch({ prefix: `ASSET-${model.id.slice(-12).toUpperCase()}`, quantity: 1 }); setConfirm('add') }}>入库</button>}
      <button type="button" className="btn btn--primary" disabled={!!busy || !valid || !changed} onClick={save}>{model ? '保存' : '创建型号'}</button>
    </>}>
      {model && <p className="muted small">在库 {stockTotal(model)} 件：可借 {stock.available || 0} · 已预留 {stock.reserved || 0} · 在借 {stock.loaned || 0} · 维修中 {stock.maintenance || 0} · 丢失 {stock.lost || 0}{stock.retired ? ` · 已退役 ${stock.retired}` : ''}{model.archived ? ' · 已下架' : ''}</p>}
      {error && !confirm && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
      <fieldset className="model-edit" disabled={!!busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <Field label="名称" required><input className="input" value={form.title} maxLength={100} onChange={set('title')} /></Field>
        <Field label="型号"><input className="input" value={form.variant} maxLength={60} onChange={set('variant')} /></Field>
        <Field label="附件" className="model-edit__wide"><input className="input" value={form.accessories} maxLength={300} onChange={set('accessories')} /></Field>
        <Field label="队伍常规配额（件/队）" required><input className="input" type="number" min={1} max={50} value={form.requestLimit} onChange={set('requestLimit')} /></Field>
        <Field label="分类"><select className="select" value={form.category} onChange={set('category')}>{material.CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="说明" className="model-edit__wide" count={form.description.length} max={1000}><textarea className="textarea" rows={3} value={form.description} maxLength={1000} onChange={set('description')} /></Field>
      </fieldset>
    </Modal>
    <ConfirmDialog open={confirm === 'add'} title={`入库 · ${model?.name}`} confirmLabel="入库并查看标签" busy={!!busy} confirmDisabled={!prefixOk}
      onConfirm={async () => { let added; await run('add', async () => { added = await material.addAssets(model.id, batch.prefix, batch.quantity) }, `已入库 ${batch.quantity} 件`); if (added) { setConfirm(null); navigate(`/admin/materials/labels?model=${encodeURIComponent(model.id)}`, { state: { addedAssetIds: added.assetIds || [] } }) } }} onCancel={() => setConfirm(null)}>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}

      <Field label="数量" required><input className="input" type="number" min={1} max={100} value={batch.quantity} onChange={e => setBatch(b => ({ ...b, quantity: e.target.valueAsNumber || 0 }))} /></Field>
    </ConfirmDialog>
    <ConfirmDialog open={confirm === 'delist' || confirm === 'relist'} title={confirm === 'delist' ? `下架 ${model?.name}？` : `恢复上架 ${model?.name}？`} confirmLabel={confirm === 'delist' ? '下架' : '恢复上架'} tone={confirm === 'delist' ? 'danger' : 'primary'} busy={!!busy}
      onConfirm={async () => { if (await run('archive', () => material.setArchived(model.id, confirm === 'delist'), confirm === 'delist' ? '已下架' : '已恢复上架')) setConfirm(null) }} onCancel={() => setConfirm(null)}>
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
    </ConfirmDialog>
  </>
}

const OPERATION_KINDS = [['', '全部记录'], ['requests', '申请与审批'], ['lending', '预留与借还'], ['stock', '型号与入库']]
function Operations({ dir, page, params, update, onPage }) {
  const q = params.get('q') || ''
  const kind = OPERATION_KINDS.some(([k]) => k === params.get('kind')) ? params.get('kind') : ''
  const { data, error, load } = usePaged('operations', page, { q, kind })
  return <>
    <div className="toolbar material-toolbar">
      <div className="tabs" role="tablist" aria-label="记录类型">
        {OPERATION_KINDS.map(([k, label]) => <button key={k || 'all'} type="button" role="tab" aria-selected={kind === k} onClick={() => update({ kind: k, page: '' })}>{label}</button>)}
      </div>
      <span className="toolbar__spacer" />
      <SearchBox value={q} onChange={value => update({ q: value, page: '' })} placeholder="搜索人员或设备编号" />
    </div>
    {ListState({ error, data, onRetry: load, empty: q || kind ? '没有符合条件的记录。' : '还没有操作记录。' }) || (
      <div className="table-wrap">
        <table className="table table--stack">
          <thead><tr><th>时间</th><th>操作人</th><th>操作</th><th>内容</th></tr></thead>
          <tbody>
            {data.items.map(o => (
              <tr key={o._id}>
                <td className="num" data-label="时间">{formatFull(o.createdAt)}</td>
                <td data-label="操作人">{personName(o.actorName) || dir.person(o.actor)}</td>
                <td data-label="操作">{COMMANDS[o.command] || o.command}</td>
                <td className="wrap small" data-label="内容">{summary(o, dir)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {data && <Pager pagination={data.pagination} onPage={onPage} />}
  </>
}

function ApprovalPanel({ title, onClose, actions, footer, children, busy }) {
 const bar = footer !== undefined ? footer : actions
 return <aside className="approval-panel" aria-label={title}><div className="approval-panel__head"><h2>{title}</h2><button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={onClose}>收起</button></div><div className="approval-panel__body">{children}</div>{bar && <div className="approval-panel__actions">{bar}</div>}</aside>
}
