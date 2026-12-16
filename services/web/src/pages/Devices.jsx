import { Link, useSearchParams } from 'react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import QuantityStepper from '../components/QuantityStepper'
import '../styles/material-design.css'
import StockLevel from '../components/StockLevel'
import { Page } from '../components/Shell'
import { Alert, ConfirmDialog, Empty, Field, Loading, Modal, useAction } from '../components/ui'
import { errorMessage } from '../lib/api'
import { formatFull, formatTime } from '../lib/format'
import * as material from '../lib/material'
import { REQUEST_TONE } from '../lib/tones'

const ACTIVE = ['pending', 'approved', 'loaned', 'partiallyLoaned', 'partiallyReturned']
const TONE = REQUEST_TONE

// Participant devices: pick several models, submit them as one application with a purpose,
// follow the application, see current and past loans.
export default function Devices() {
  const [params, setParams] = useSearchParams()
  const tab = ['catalog','records'].includes(params.get('tab')) ? params.get('tab') : 'catalog'
  const [data, setData] = useState(null)
  const [category, setCategory] = useState('全部设备')
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [recordView, setRecordView] = useState('applications')
  const [search, setSearch] = useState('')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [quantities, setQuantities] = useState({})
  // The devices picked for the next application: { modelId: { quantity, reason } }
  const [cart, setCart] = useState({})
  const [purpose, setPurpose] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const generation = useRef(0)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    const current = ++generation.current
    try {
      const [state, models, applications, loans] = await Promise.all([material.state(), material.list('models', { limit: 200 }), material.list('applications', { limit: 100 }), material.list('loans', { limit: 100 })])
      if (current === generation.current) { setData({ state, models: models.items, applications: applications.items, requests: applications.items.flatMap(a => a.items), loans: loans.items, refreshedAt: new Date() }); setError(null) }
    } catch (e) { if (current === generation.current) setError(e) }
  }, [])
  useEffect(() => {
    load(); const refresh = () => { if (!document.hidden) load() }; const timer = setInterval(refresh, 5000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); generation.current++ }
  }, [load])
  const { busy, error: actionError, run } = useAction(load)
  const [confirm, setConfirm] = useState(null)

  if (error) return <Page><Alert tone="danger" title="无法加载设备信息" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!data) return <Page><Loading /></Page>
  const canApply = data.state.canApply === true
  const models = data.models.filter(m => !m.archived)
  const keyword = search.trim().toLowerCase()
  const matches = m => (!availableOnly || m.available > 0) && [m.name, m.description, m.accessories, m.category].filter(Boolean).join(' ').toLowerCase().includes(keyword)
  const visible = models.filter(m => matches(m) && (category === '全部设备' || (m.category || '其他设备') === category))
  const categories = material.CATEGORIES.filter(c => models.some(m => (m.category || '其他设备') === c))
  const modelName = id => data.models.find(m => m.id === id)?.name || '设备'
  const activeFor = id => data.requests.find(r => r.modelId === id && ACTIVE.includes(r.status))
  const modelOf = id => data.models.find(m => m.id === id)
  const picked = Object.entries(cart).filter(([id]) => modelOf(id) && !modelOf(id).archived)
  const pickedCount = picked.reduce((n, [, c]) => n + Number(c.quantity || 0), 0)
  const allowance = m => m.quotaRemaining ?? (m.requestLimit ?? 1)
  const itemOk = ([id, c]) => { const m = modelOf(id), q = Number(c.quantity); return Number.isInteger(q) && q >= 1 && q <= Math.min(50, m.available) && (q <= allowance(m) || !!c.reason?.trim()) }
  const canSubmit = canApply && picked.length > 0 && picked.every(itemOk) && !!purpose.trim()
  const setItem = (id, change) => setCart(c => ({ ...c, [id]: { ...c[id], ...change } }))
  const drop = id => setCart(c => { const next = { ...c }; delete next[id]; return next })
  async function submit() {
    const items = picked.map(([modelId, c]) => ({ modelId, quantity: Number(c.quantity), excessReason: Number(c.quantity) > allowance(modelOf(modelId)) ? c.reason.trim() : '' }))
    if (await run('apply', () => material.apply(purpose.trim(), items), `已提交 ${items.length} 种设备的申请`)) { setCart({}); setPurpose(''); setReviewing(false); setParams({ tab: 'records' }) }
  }

  const partialCancel = confirm && !confirm.items.every(r => r.status === 'pending')
  return (
    <Page className="hardware-lab participant-ui">
      <div className="page-head">
        <div><h1 className="ui-title">硬件实验室</h1></div>
      </div>
      {!data.state.eligible && <Alert tone="info" title="确认参赛后才能申请设备" />}
      {data.state.eligible && !canApply && <Alert tone="info" title="完成组队后才能申请设备" action={<Link className="btn btn--ghost btn--sm" to="/team">去组队</Link>}>请先创建队伍，或等待队长通过入队申请。设备配额按队伍合并计算。</Alert>}
      {actionError && <Alert tone="danger" title="操作没有完成">{errorMessage(actionError)}</Alert>}
      <div className="lab-workspace">
        <aside className={`lab-sidebar${navigationOpen ? ' is-open' : ''}`} aria-label="实验室导航">
          <button type="button" className="lab-navigation-toggle" aria-expanded={navigationOpen} aria-controls="lab-navigation-body" onClick={() => setNavigationOpen(v => !v)}>
            <span>{tab === 'catalog' ? `可借硬件 · ${category}` : '申请与借还'}</span><span>{navigationOpen ? '收起 −' : '切换 +'}</span>
          </button>
          <div id="lab-navigation-body" className="lab-navigation-body">
      <nav className="lab-section-tabs" role="tablist" aria-label="硬件实验室分区" aria-orientation="vertical">
        {[['catalog','可借硬件',models.length],['records','申请与借还',data.applications.length]].map(([key,label,count]) => (
          <button type="button" role="tab" aria-selected={tab===key} key={key} onClick={() => { setParams({ tab: key }); setNavigationOpen(false) }}>
            {label}{count !== null && count !== undefined && <span className="count" aria-hidden="true">{count}</span>}
          </button>
        ))}
      </nav>
            {tab === 'catalog' && <div className="lab-sidebar-categories"><h2>设备分类</h2>
          <nav className="lab-chips" role="group" aria-label="设备分类">{['全部设备', ...categories].map(c => (
            <button type="button" key={c} className={`chip ${category === c ? 'active' : ''}`} aria-pressed={category === c} onClick={() => { setCategory(c); setNavigationOpen(false) }}>{c}</button>
          ))}</nav>
            </div>}
          </div>
        </aside>
        <div className="lab-workspace-content">
      <div hidden={tab !== 'catalog'}>
      <section aria-labelledby="models-title" className="stack lab-catalog-layout">
        <h2 id="models-title" className="sr-only">可申请的设备</h2>
        <div className="lab-filters">
          <div className="lab-catalog-search"><label className="search"><span className="sr-only">搜索设备</span><input className="input" type="search" placeholder="搜索名称、用途或附件" value={search} onChange={e => setSearch(e.target.value)} /></label></div>

          <label className="lab-available-toggle"><input type="checkbox" checked={availableOnly} onChange={e => setAvailableOnly(e.target.checked)} />仅看有余量</label>
          <div className="lab-filter-meta">
            <p className="muted" role="status">{visible.length} 种设备 · 当前可借 {visible.reduce((n, m) => n + m.available, 0)} 件</p>
            <div className="lab-refresh" role="status" aria-label="库存刷新状态"><span>更新于 {formatTime(data.refreshedAt)}</span><button className="btn btn--quiet btn--sm" onClick={load}>刷新余量</button></div>
          </div>
        </div>
        <div className="lab-catalog-main">
        {!models.length ? <Empty mark="0">暂无设备。</Empty> : !visible.length ? <div className="card card-pad muted">没有符合条件的设备。<button className="btn btn--ghost btn--sm" onClick={() => { setCategory('全部设备'); setSearch(''); setAvailableOnly(false) }}>清除筛选</button></div> : (
          <div className="model-grid">
            {visible.map(m => {
              const active = activeFor(m.id), inCart = cart[m.id]
              const quantity = inCart ? inCart.quantity : quantities[m.id] ?? 1
              const limit = m.requestLimit ?? 1
              const n = Number(quantity), valid = Number.isInteger(n) && n >= 1 && n <= Math.min(50, m.available)
              return (
                <article key={m.id} className={`card model-card lab-device${inCart ? ' is-picked' : ''}`}>
                  <header className="lab-device-heading"><div className="row"><b>{m.name}</b><span className="toolbar__spacer" /><span className={`badge ${m.available ? 'badge--confirmed' : 'badge--draft'}`}>{m.available ? (canApply ? '可申请' : '有余量') : '暂无余量'}</span></div>
                  <span className="lab-category-label">{m.category || '其他设备'}</span></header>
                  <StockLevel model={m} />
                  {(m.description || m.accessories) && <details className="lab-device-details"><summary>设备说明与附件</summary>{m.description && <p className="prewrap">{m.description}</p>}{m.accessories && <p><span className="muted">附件：</span>{m.accessories}</p>}</details>}
                  <div className="lab-request">
                    <div className="lab-request__quantity"><div><span className="field__label">申请数量</span><span className="muted small">{canApply ? `配额 ${limit} · 已用 ${m.quotaUsed || 0} · 本次 ${n}` : '完成组队后开放申请'}</span></div>
                    <QuantityStepper label={`${m.name} 申请数量`} value={quantity} max={Math.min(50, m.available)} disabled={!!busy || !canApply || !m.available}
                      onChange={value => (inCart ? setItem(m.id, { quantity: value }) : setQuantities(q => ({ ...q, [m.id]: value })))} /></div>
                    {canApply && n > allowance(m) && <p className="lab-quota-note">超出队伍剩余常规配额 {allowance(m)} 件，提交时需补充超额理由</p>}
                  </div>
                  <div className="row row--end">
                    {active && <><span className={`badge badge--${TONE[active.status]}`}>已有：{material.requestStatus(active)}</span><span className="toolbar__spacer" /></>}
                    {inCart
                      ? <button type="button" className="btn btn--ghost" disabled={!!busy} onClick={() => drop(m.id)}>已加入 · 移出</button>
                      : <button type="button" className="btn btn--ghost" disabled={!canApply || !valid || !!busy} onClick={() => setCart(c => ({ ...c, [m.id]: { quantity: n, reason: '' } }))}>加入申请</button>}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div></section>

      </div>
      {tab === 'catalog' && picked.length > 0 && (
        <div className="lab-cart" role="region" aria-label="待提交的申请">
          <div className="lab-cart__summary">已选 <b>{picked.length}</b> 种 · <b>{pickedCount}</b> 件<span className="lab-cart__hint">尚未提交，下一步填写用途</span></div>
          <span className="toolbar__spacer" />
          <button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => setCart({})}>清空</button>
          <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => setReviewing(true)}>填写用途并提交 <i className="arrow" aria-hidden="true">→</i></button>
        </div>
      )}

      <div hidden={tab !== 'records'}>
        {tab === 'records' && <div className="record-metrics">
          <span><b>{data.loans.filter(l => l.active).length}</b> 件在借</span>
          <span><b>{data.applications.flatMap(a => a.items).reduce((n, r) => n + (r.reservedQuantity || 0), 0)}</b> 件待领取</span>
          <span><b>{data.applications.flatMap(a => a.items).filter(r => r.status === 'pending').reduce((n, r) => n + (r.quantity || 1), 0)}</b> 件待审批</span>
        </div>}
        <div className="tabs record-view-tabs" role="tablist" aria-label="记录类型">
          <button type="button" role="tab" aria-selected={recordView === 'applications'} aria-controls="application-records" onClick={() => setRecordView('applications')}>申请进度 <em>{data.applications.length}</em></button>
          <button type="button" role="tab" aria-selected={recordView === 'loans'} aria-controls="loan-records" onClick={() => setRecordView('loans')}>设备借还明细 <em>{data.loans.length}</em></button>
        </div>

        <div className="participant-records participant-records--single">

      <section id="application-records" hidden={recordView !== 'applications'} className="card card--flush" aria-labelledby="requests-title">
        <div className="notifications__head"><h2 id="requests-title" className="card__title">我的申请</h2><span className="muted">{data.applications.length} 条</span></div>
        {!data.applications.length ? <Empty mark="0">还没有申请记录。</Empty> : (
          <ul className="inbox">
            {data.applications.map(a => (
              <li key={a.id}>
                <div>
                  <h3>{a.items.map(r => `${modelName(r.modelId)} × ${r.quantity || 1}`).join('、')}</h3>

                  {a.items.find(r => r.rejectReason) && <p className="small">{a.status === 'rejected' ? '未批准原因' : '部分未批准原因'}：{a.items.find(r => r.rejectReason).rejectReason}</p>}
                  {/* A partly approved application: rows granted fewer devices, or none, say so. */}
                  {a.items.map(r => <span key={r.id} className="small muted">{modelName(r.modelId)}：{r.status === 'rejected' ? '未批准' : <>{r.requestedQuantity > (r.quantity || 1) && `批准 ${r.quantity} / 申请 ${r.requestedQuantity} · `}{[['待领取',r.reservedQuantity],['在借',r.loanedQuantity],['完好归还',r.returnedQuantity],['损坏',r.damagedQuantity],['丢失',r.lostQuantity],['已释放',r.releasedQuantity]].filter(([,n]) => n > 0).map(([label,n]) => `${label} ${n} 件`).join(' · ') || material.requestStatus(r)}</>}</span>)}
                  {(a.purpose || a.items.some(r => r.exceedsQuota)) && <details className="request-purpose request-notes"><summary>用途与申请说明{a.items.some(r => r.exceedsQuota) ? ' · 含超额理由' : ''}</summary><dl>
                    {a.purpose && <div><dt>申请用途</dt><dd>{a.purpose}</dd></div>}
                    {a.items.filter(r => r.exceedsQuota).map(r => <div key={r.id}><dt>{modelName(r.modelId)} · 超额理由</dt><dd>{r.excessReason || '未记录'}<small>提交时配额 {r.requestLimit} 件 · 已用 {r.quotaUsed || 0} 件</small></dd></div>)}
                  </dl></details>}
                  <span className="mono muted small">{formatFull(a.createdAt)}</span>
                </div>
                <div className="row">
                  <span className={`badge badge--${TONE[a.status] || 'draft'}`}>{material.requestStatus(a)}</span>
                  {(a.status === 'pending' || a.hasPending) && <button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => setConfirm(a)}>{a.status === 'pending' && a.items.every(r => r.status === 'pending') ? '撤销' : '撤销待审项'}</button>}
                </div>
              </li>
            ))}
          </ul>
        )}

      </section>

      <section id="loan-records" hidden={recordView !== 'loans'} className="card card--flush" aria-labelledby="loans-title">
        <div className="notifications__head"><h2 id="loans-title" className="card__title">借用记录</h2><span className="muted">{data.loans.filter(l => l.active).length} 件在借</span></div>
        {!data.loans.length ? <Empty mark="0">暂无借用记录。</Empty> : (
          <ul className="inbox">
            {data.loans.map(l => (
              <li key={l.id}>
                <div>
                  <h3>{modelName(l.modelId)}</h3>
                  <span className="mono muted loan-meta">设备编号：{l.assetCode}</span>
                  <span className="muted loan-meta">借出 {formatFull(l.createdAt)}{l.returnedAt ? ` · ${l.condition === 'lost' ? '登记丢失' : '归还'} ${formatFull(l.returnedAt)}` : ''}{l.teamName ? ` · ${l.teamName}` : ''}</span>
                  {!l.active && (l.returnNote || ['damaged','lost'].includes(l.condition)) && <div className="loan-outcome-note"><strong>{l.condition === 'lost' ? '丢失登记说明' : l.condition === 'damaged' ? '损坏与归还处理说明' : '归还说明'}</strong><p>{l.returnNote || '未填写处理说明'}</p></div>}
                  {l.resolution && <div className="loan-outcome-note loan-outcome-note--resolved"><strong>后续处理：{l.resolution.state === 'available' ? '已复检入库' : '复检完成 · 已退役'}</strong><span className="muted small">{formatFull(l.resolution.at)}</span><p>{l.resolution.note}</p></div>}
                </div>
                <span className={`badge ${l.active ? 'badge--review' : l.condition === 'normal' ? 'badge--confirmed' : 'badge--rejected'}`}>{l.resolution && '当次记录：'}{l.active ? '在借' : { normal: '已归还', damaged: '已归还 · 损坏', lost: '丢失' }[l.condition] || '已归还'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

        </div>
      </div>
        </div>
      </div>
      <ConfirmDialog open={!!confirm} title={partialCancel ? '撤销剩余待审批项？' : '撤销申请？'} confirmLabel={partialCancel ? '撤销待审项' : '撤销申请'} tone="danger" busy={!!busy}
        onConfirm={async () => { await run('cancel', () => material.cancelApplication(confirm.id), partialCancel ? '待审批项已撤销' : '申请已撤销'); setConfirm(null) }} onCancel={() => setConfirm(null)}>
        {partialCancel && <p>仅撤销剩余待审批项，已批准的设备和其他已处理项不受影响。</p>}
        <p>{confirm?.items.filter(r => r.status === 'pending').map(r => modelName(r.modelId)).join('、')}</p>
      </ConfirmDialog>

      {reviewing && (
        <Modal wide title="提交设备申请" busy={!!busy} onClose={() => setReviewing(false)} actions={<button type="button" className="btn btn--primary" disabled={!canSubmit || !!busy} onClick={submit}>提交申请</button>}>
          {actionError && <Alert tone="danger" title="申请没有提交">{errorMessage(actionError)}</Alert>}
          {!picked.length ? <Empty mark="0">还没有选择设备。</Empty> : (
            <ul className="lab-cart-items">
              {picked.map(([id, c]) => {
                const m = modelOf(id), q = Number(c.quantity), limit = m.requestLimit ?? 1
                return (
                  <li key={id}>
                    <div className="lab-cart-items__row">
                      <div><b>{m.name}</b><span className="muted small">可借 {m.available} · {canApply ? `配额 ${limit} · 已用 ${m.quotaUsed || 0} · 本次 ${q}` : '完成组队后开放申请'}</span></div>
                      <QuantityStepper label={`${m.name} 数量`} value={c.quantity} max={Math.min(50, m.available)} disabled={!!busy} onChange={value => setItem(id, { quantity: value })} />
                      <button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => drop(id)}>移出</button>
                    </div>
                    {q > allowance(m) && <Field label={`超额理由（超出常规配额 ${q - allowance(m)} 件）`} required><textarea className="textarea" rows={2} maxLength={1000} value={c.reason || ''} aria-label={`${m.name} 超额申请理由`} onChange={e => setItem(id, { reason: e.target.value })} /></Field>}
                  </li>
                )
              })}
            </ul>
          )}
          <Field label="用途" required count={purpose.length} max={1000}><textarea className="textarea" rows={3} maxLength={1000} value={purpose} onChange={e => setPurpose(e.target.value)} /></Field>
        </Modal>
      )}
    </Page>
  )
}
