import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Page } from '../../components/Shell'
import '../../styles/guardian-flow.css'
import ApplicationReviewTabs from '../../components/ApplicationReviewTabs'
import GuardianPrivacy from '../../components/GuardianPrivacy'
import { Alert, Badge, ConfirmDialog, Loading } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { formatDateTime } from '../../lib/format'
import { optionLabel } from '../../lib/application'
import { SearchBox } from './useApplications'

const statusLabel = { pending: '待联系', confirmed: '已确认', declined: '未同意' }
export default function Guardians() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1), q = params.get('q') || '', status = params.get('status') || ''
  const [data, setData] = useState(null), [error, setError] = useState(null), [selected, setSelected] = useState(null), [checks, setChecks] = useState({}), [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const change = values => setParams(current => {
    const next = new URLSearchParams(current)
    if (!Object.hasOwn(values, 'page')) next.delete('page')
    for (const [key, value] of Object.entries(values)) if (value) next.set(key, String(value)); else next.delete(key)
    return next
  })
  const load = useCallback(async () => {
    const n = ++sequence.current
    try { const value = await ddc.guardians({ page, limit: 50, ...(q ? { q } : {}), ...(status ? { status } : {}) }); if (n === sequence.current) { setData(value); setError(null) } }
    catch (e) { if (n === sequence.current) setError(e) }
  }, [page, q, status])
  useEffect(() => { load(); return () => { sequence.current++ } }, [load])
  async function decide(nextStatus) {
    setBusy(true); setError(null)
    try { await ddc.decideGuardian(selected.id, { version: selected.version, status: nextStatus, ...checks }); setSelected(null); setChecks({}); await load() }
    catch (e) { setError(e); if (e.code === 'VERSION_CONFLICT') { setSelected(null); await load(); setError(e) } }
    finally { setBusy(false) }
  }
  return <Page wide className="guardian-admin">
    <div className="page-head"><h1 className="ui-title">报名审核</h1><button className="btn btn--ghost btn--sm" onClick={load}>刷新</button></div>
    <ApplicationReviewTabs />
    {error && !selected && <Alert tone="danger" title="操作未完成">{errorMessage(error)}</Alert>}
    <section className="card card--flush">
      <div className="guardian-toolbar"><div><h2 className="ui-h3">监护人确认</h2><span className="muted small">{data ? `共 ${data.total} 人` : ''}</span></div>
        <div className="guardian-toolbar__filters"><SearchBox value={q} onChange={q => change({ q })} placeholder="搜索姓名或联系电话" />
          <select className="select" aria-label="监护人确认状态" value={status} onChange={e => change({ status: e.target.value })}>
            <option value="">全部状态</option>{Object.entries(statusLabel).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </div>
      </div>
      {!data ? <Loading /> : <>
        <div className="table-wrap"><table className="table table--stack"><thead><tr><th>选手</th><th>报名状态</th><th>年龄段</th><th>监护人电话</th><th>确认状态</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>{data.items.map(r => <tr key={r.id}>
            <td data-label="选手">{r.registrationId ? <Link to={`/admin/applications/${r.registrationId}`}>{r.name || r.user}</Link> : r.name || r.user}</td>
            <td data-label="报名状态">{r.applicationStatus ? <Badge status={r.applicationStatus} stage={r.applicationStage} /> : '—'}</td>
            <td data-label="年龄段">{optionLabel('ageGroup', r.ageGroup)}</td><td data-label="监护人电话" className="num">{r.phone}</td>
            <td data-label="确认状态"><span className={`badge badge--${r.status === 'confirmed' ? 'confirmed' : r.status === 'declined' ? 'rejected' : 'pending'}`}>{statusLabel[r.status] || r.status}</span></td>
            <td data-label="更新时间" className="num">{formatDateTime(r.updatedAt)}</td>
            <td className={`guardian-action${r.status === 'pending' ? '' : ' is-empty'}`}>{r.status === 'pending' && <button className="btn btn--ghost btn--sm" onClick={() => { setError(null); setChecks({}); setSelected(r) }}>记录确认结果</button>}</td>
          </tr>)}</tbody></table></div>
        {!data.items.length && <p className="guardian-empty muted">暂无符合条件的确认记录</p>}
        <div className="guardian-pagination"><button className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => change({ page: page - 1 })}>上一页</button><span className="muted small">第 {page} 页 · 共 {data.total} 人</span><button className="btn btn--ghost btn--sm" disabled={page * data.limit >= data.total} onClick={() => change({ page: page + 1 })}>下一页</button></div>
      </>}
    </section>
    <ConfirmDialog open={!!selected} title="记录监护人确认" confirmLabel="确认同意" busy={busy} confirmDisabled={!checks.guardianIdentityConfirmed || !checks.participationConfirmed || !checks.informationConfirmed} onConfirm={() => decide('confirmed')} onCancel={() => setSelected(null)}>
      <p>{selected?.name || selected?.user} · {selected?.phone}</p><p>联系监护人后记录确认结果。</p><GuardianPrivacy />
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      {[['guardianIdentityConfirmed', '对方确认是选手的父母或其他监护人'], ['participationConfirmed', '同意选手参加本次活动'], ['informationConfirmed', '同意报名所需个人信息的处理']].map(([key, label]) => <label key={key} className="check"><input type="checkbox" checked={!!checks[key]} disabled={busy} onChange={e => setChecks(x => ({ ...x, [key]: e.target.checked }))} /><span>{label}</span></label>)}
      <button className="btn btn--danger btn--sm" disabled={busy} onClick={() => decide('declined')}>记录不同意</button>
    </ConfirmDialog>
  </Page>
}
