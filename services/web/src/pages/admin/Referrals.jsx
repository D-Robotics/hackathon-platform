import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Empty, Loading, Modal, useToast } from '../../components/ui'
import { NORMAL_APP_PATH, SITE_PATH } from '../../lib/config'
import { downloadCsv } from '../../lib/csv'
import { errorMessage } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { Pager, SearchBox, useFilterParams } from './useApplications'
import * as ddc from '../../lib/ddc'
import './referrals.css'

const TYPES = [
  { value: 'internal_dgp', scope: 'internal', label: 'DGP 计划', full: '内部 · DGP 计划' },
  { value: 'internal_inviter', scope: 'internal', label: '内部邀请人', full: '内部 · 内部邀请人' },
  { value: 'external_partner', scope: 'external', label: '合作方', full: '外部 · 合作方' },
  { value: 'external_inviter', scope: 'external', label: '外部邀请人', full: '外部 · 外部邀请人' },
]
const typeOf = item => TYPES.find(t => t.value === item.category) || TYPES[2]
const referralLinks = code => ({ home: `${window.location.origin}${SITE_PATH}/?ref=${code}`, apply: `${window.location.origin}${NORMAL_APP_PATH}/apply?ref=${code}` })

export default function Referrals() {
  const [data, setData] = useState(null), [names, setNames] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false), [newType, setNewType] = useState('external_partner')
  const [manageCode, setManageCode] = useState(null), [editedType, setEditedType] = useState('external_partner')
  const [params, update] = useFilterParams(), toast = useToast()
  const scope = params.get('scope') || '', category = params.get('category') || '', q = params.get('q') || '', status = params.get('status') || '', activity = params.get('activity') || '', order = params.get('sort') || 'latest'
  const filtered = (data?.items || []).filter(i => (!scope || typeOf(i).scope === scope) && (!category || typeOf(i).value === category) && (!q || `${i.name} ${i.code}`.toLocaleLowerCase().includes(q.toLocaleLowerCase())) && (!status || i.disabled === (status === 'disabled')) && (!activity || (activity === 'any' ? i.submitted > 0 : !i.submitted)))
    .sort((a, b) => order === 'name' ? a.name.localeCompare(b.name, 'zh-CN') : order === 'submitted' ? b.submitted - a.submitted || a.name.localeCompare(b.name, 'zh-CN') : String(b.createdAt).localeCompare(String(a.createdAt)) || a.name.localeCompare(b.name, 'zh-CN'))
  const page = Math.min(Math.max(1, Number(params.get('page')) || 1), Math.max(1, Math.ceil(filtered.length / 20)))
  const rows = filtered.slice((page - 1) * 20, page * 20), managing = data?.items.find(i => i.code === manageCode)
  const hasFilters = !!(scope || category || q || status || activity)
  const pasted = () => [...new Set(names.split('\n').map(v => v.trim()).filter(Boolean))]
  async function load() { try { setData(await ddc.referrals()); setError(null) } catch (e) { setError(e) } }
  useEffect(() => { load() }, [])
  async function create(e) {
    e?.preventDefault()
    if (!pasted().length) return
    setBusy(true); setError(null)
    try {
      const result = await ddc.createReferrals(pasted(), newType), existing = result.items.filter(i => i.existing).length
      toast(existing ? `已创建 ${result.items.length - existing} 个邀请链接，${existing} 个名称已存在，沿用原链接` : `已创建 ${result.items.length} 个邀请链接`)
      setNames(''); setCreating(false); await load()
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  async function change(fn, message) {
    setBusy(true); setError(null)
    try { await fn(); await load(); toast(message); return true } catch (e) { setError(e); return false } finally { setBusy(false) }
  }
  function exportCsv() {
    downloadCsv('partner-links', [
      ['名称', i => i.name], ['类型', i => typeOf(i).full], ['来源标识', i => i.code], ['状态', i => i.disabled ? '已停用' : '启用'],
      ['活动首页链接', i => referralLinks(i.code).home], ['直达报名链接', i => referralLinks(i.code).apply],
      ['报名', i => i.submitted], ['录取', i => i.admitted], ['确认参赛', i => i.confirmed], ['创建时间', i => formatDateTime(i.createdAt)],
    ], filtered)
  }
  async function copy(url) { try { await navigator.clipboard.writeText(url); toast('链接已复制') } catch { toast('请在管理中复制完整链接') } }
  const clear = () => update({ scope: '', category: '', q: '', status: '', activity: '' })
  const problem = error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>
  return <Page wide>
    <div className="page-head"><h1 className="ui-h2">合作伙伴链接</h1><div className="row wrap">
      {data?.items.length > 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={exportCsv}>导出 CSV</button>}
      <button type="button" className="btn btn--primary btn--sm" onClick={() => { setError(null); setCreating(true); setNewType(category || (scope === 'internal' ? 'internal_inviter' : 'external_partner')) }}>创建链接</button>
    </div></div>
    {!creating && !managing && problem}
    {!data && !error && <Loading />}
    {data && <section className="card card--flush referral-list" aria-label="邀请来源链接">
      <div className="referral-tools">
        <SearchBox label="搜索合作伙伴" placeholder="搜索名称或来源标识" value={q} onChange={value => update({ q: value })} />
        <label className="field">来源范围<select className="select" aria-label="来源范围" value={scope} onChange={e => update({ scope: e.target.value, category: '' })}><option value="">内部与外部</option><option value="internal">内部</option><option value="external">外部</option></select></label>
        <label className="field">来源类型<select className="select" aria-label="来源类型" value={category} onChange={e => update({ category: e.target.value })}><option value="">全部类型</option>{TYPES.filter(t => !scope || t.scope === scope).map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
        <label className="field">链接状态<select className="select" aria-label="链接状态" value={status} onChange={e => update({ status: e.target.value })}><option value="">全部状态</option><option value="enabled">启用中</option><option value="disabled">已停用</option></select></label>
        <label className="field">报名情况<select className="select" aria-label="报名情况" value={activity} onChange={e => update({ activity: e.target.value })}><option value="">全部报名</option><option value="any">已有报名</option><option value="none">暂无报名</option></select></label>
      </div>
      <div className="referral-summary"><span className="muted small">{filtered.length} 个链接{data.conferenceSubmitted > 0 && ` · 大会 H5 报名 ${data.conferenceSubmitted} 人`}</span><span className="toolbar__spacer" />{hasFilters && <button type="button" className="link-btn" onClick={clear}>清除筛选</button>}<select className="select" aria-label="排序方式" value={order} onChange={e => update({ sort: e.target.value })}><option value="latest">最近创建</option><option value="name">名称排序</option><option value="submitted">报名人数</option></select></div>
      {!rows.length ? <Empty mark="↗" title={data.items.length ? '没有符合条件的合作伙伴' : '还没有邀请链接'} /> : <div className="table-wrap"><table className="table table--fixed referrals-table">
        <colgroup><col /><col style={{ width: 76 }} /><col style={{ width: 76 }} /><col style={{ width: 90 }} /><col style={{ width: 290 }} /></colgroup>
        <thead><tr><th>名称 / 类型</th><th>报名</th><th>录取</th><th>确认参赛</th><th>操作</th></tr></thead>
        <tbody>{rows.map(item => { const links = referralLinks(item.code); return <tr key={item.code}>
          <td className="referral-person"><div className="row wrap"><b>{item.name}</b>{item.disabled && <span className="badge badge--draft">已停用</span>}</div><span className="muted small">{typeOf(item).full}</span></td>
          <td className="num referral-count" data-label="报名">{item.submitted}</td><td className="num referral-count" data-label="录取">{item.admitted}</td><td className="num referral-count" data-label="确认参赛">{item.confirmed}</td>
          <td className="referral-actions"><button type="button" className="btn btn--ghost btn--sm" onClick={() => copy(links.home)}>复制首页</button><button type="button" className="btn btn--ghost btn--sm" onClick={() => copy(links.apply)}>复制报名</button><button type="button" className="btn btn--ghost btn--sm" onClick={() => { setError(null); setManageCode(item.code); setEditedType(typeOf(item).value) }}>管理</button></td>
        </tr> })}</tbody>
      </table></div>}
      <Pager pagination={{ page, limit: 20, total: filtered.length, hasMore: page * 20 < filtered.length }} onPage={value => update({ page: String(value) })} />
    </section>}
    {creating && <Modal title="创建邀请链接" onClose={() => setCreating(false)} busy={busy} dirty={!!names.trim()} onSave={create} actions={<button type="button" className="btn btn--primary" disabled={busy || !pasted().length} onClick={create}>{busy ? '创建中…' : `生成邀请链接${pasted().length > 1 ? `（${pasted().length} 个）` : ''}`}</button>}>
      {problem}<label className="field">链接类型<select className="select" aria-label="链接类型" value={newType} onChange={e => setNewType(e.target.value)}>{TYPES.map(t => <option key={t.value} value={t.value}>{t.full}</option>)}</select></label>
      <form className="stack-sm" onSubmit={create}><label className="field">名称（每行一个）<textarea className="textarea" rows={Math.min(6, Math.max(2, pasted().length))} aria-label="合作伙伴名称，每行一个" maxLength={100 * 101} value={names} onChange={e => setNames(e.target.value)} placeholder="填写计划、合作方或邀请人名称" /></label></form>
    </Modal>}
    {managing && <Modal title={managing.name} onClose={() => setManageCode(null)} busy={busy} dirty={editedType !== typeOf(managing).value} onSave={() => change(() => ddc.setReferralCategory(managing.code, editedType), '链接类型已保存')} actions={<><Link className="btn btn--ghost" to={`/admin/applications?referral=${managing.code}`}>查看报名</Link><button type="button" className="btn btn--primary" disabled={busy || editedType === typeOf(managing).value} onClick={() => change(() => ddc.setReferralCategory(managing.code, editedType), '链接类型已保存')}>保存类型</button></>}>
      {problem}<div className="row"><span className={`badge badge--${managing.disabled ? 'draft' : 'confirmed'}`}>{managing.disabled ? '已停用' : '启用中'}</span><span className="muted small">创建于 {formatDateTime(managing.createdAt)}</span><span className="toolbar__spacer" /><button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => change(() => ddc.setReferralStatus(managing.code, !managing.disabled), managing.disabled ? '链接已启用' : '链接已停用')}>{managing.disabled ? '启用链接' : '停用链接'}</button></div>
      <label className="field">链接类型<select className="select" aria-label="链接类型" value={editedType} onChange={e => setEditedType(e.target.value)}>{TYPES.map(t => <option key={t.value} value={t.value}>{t.full}</option>)}</select></label>
      {Object.entries(referralLinks(managing.code)).map(([key, url]) => <label className="field" key={key}>{key === 'home' ? '活动首页' : '直接报名'}<div className="referral-url"><input className="input" aria-label={`${managing.name}${key === 'home' ? '活动首页' : '直接报名'}链接`} readOnly value={url} onFocus={e => e.target.select()} /><button type="button" className="btn btn--ghost btn--sm" onClick={() => copy(url)}>复制链接</button></div></label>)}
    </Modal>}
  </Page>
}
