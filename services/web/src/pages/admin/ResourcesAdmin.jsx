import { useCallback, useEffect, useState } from 'react'
import { Page } from '../../components/Shell'
import { Alert, ConfirmDialog, Empty, Field, Loading, Modal, useAction, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { resources as exportClaims } from '../../lib/exports'
import { formatFull } from '../../lib/format'
import * as api from '../../lib/resources'
import { ResourceCard, externalLink } from '../Resources'
import { Pager } from './useApplications'

const EMPTY = {
  provider: '', title: '', category: '', badges: [], redeemUrl: '', sharedCode: '', validUntil: '',
  summary: '', instructions: '', sortOrder: 0, showVerifyInfo: false, requireCheckedIn: false, enabled: true,
}
const inputs = [
  ['provider', '合作方'], ['title', '资源名称'], ['category', '分类'], ['badges', '标签', '多个标签用逗号分隔'],
  ['redeemUrl', '领取链接'], ['sharedCode', '共享兑换码'], ['validUntil', '有效期'], ['sortOrder', '排序值', '数字较小的资源排在前面'],
]
const flags = [['showVerifyInfo', '需提示核验报名信息'], ['requireCheckedIn', '仅现场签到后可领'], ['enabled', '立即上架']]
const problem = err => err && <Alert tone="danger" title="操作没有完成">{errorMessage(err)}</Alert>

function ResourceForm({ item, onClose, reload }) {
  const [initial] = useState(() => ({ ...EMPTY, ...item, badges: (item.badges || []).join('，') }))
  const [form, setForm] = useState(initial)
  const { run, busy, error } = useAction()
  const set = (key, value) => setForm(prev => ({ ...prev, [key]: value }))
  async function save(e) {
    e.preventDefault()
    const data = Object.fromEntries(Object.keys(EMPTY).map(key => [key, form[key]]))
    data.badges = [...new Set(form.badges.split(/[,，、\n]+/).map(v => v.trim()).filter(Boolean))]
    data.sortOrder = Number(form.sortOrder)
    const ok = await run('save', () => item._id ? api.updateResource(item._id, data) : api.createResource(data), '资源已保存')
    if (ok) { onClose(); await reload() }
  }
  return <Modal wide title={item._id ? '编辑资源' : '新建资源'} onClose={onClose} dirty={form !== initial} busy={!!busy}
    actions={<button form="resource-editor" type="submit" className="btn btn--primary" disabled={!!busy}>保存</button>}>
    {problem(error)}
    <form id="resource-editor" className="resource-form" onSubmit={save}>
      {inputs.map(([key, label, hint]) => {
        const required = ['provider', 'title', 'redeemUrl'].includes(key)
        return <Field key={key} label={label} hint={hint} required={required}>
          <input name={key} aria-label={label} className="input" value={form[key]} onChange={e => set(key, e.target.value)} required={required}
            type={key === 'sortOrder' ? 'number' : key === 'redeemUrl' ? 'url' : 'text'} pattern={key === 'redeemUrl' ? 'https?://.+' : undefined} />
        </Field>
      })}
      {[['summary', '资源简介'], ['instructions', '领取说明']].map(([key, label]) => <Field className="resource-form-full" key={key} label={label}>
        <textarea name={key} className="textarea" value={form[key]} rows={key === 'instructions' ? 4 : 2} onChange={e => set(key, e.target.value)} /></Field>)}
      <div className="resource-form-full row wrap">{flags.map(([key, label]) => <label className="resource-check" key={key}>
        <input type="checkbox" name={key} checked={form[key]} onChange={e => set(key, e.target.checked)} />{label}</label>)}</div>
    </form>
  </Modal>
}

function useClaimExport(resourceId) {
  const toast = useToast()
  const action = useAction()
  const download = () => action.run('export', async () => {
    const count = await exportClaims(resourceId)
    toast(count ? `已导出 ${count} 条领取记录` : '暂无领取记录')
  })
  return { ...action, download }
}

function Claims({ item, onClose }) {
  const [page, setPage] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const exporting = useClaimExport(item._id)
  useEffect(() => {
    let active = true
    setData(null); setError(null)
    api.listResourceClaims({ resourceId: item._id, page, limit: 20 }).then(value => {
      if (active) setData(value)
    }, err => { if (active) setError(err) })
    return () => { active = false }
  }, [item._id, page, attempt])
  return <Modal wide title={`${item.title} · 领取明细`} onClose={onClose}
    actions={<button type="button" className="btn btn--primary" disabled={!!exporting.busy} onClick={exporting.download}>导出领取记录 CSV</button>}>
    {problem(exporting.error)}
    {error && <Alert tone="danger" title="无法加载领取记录" action={<button className="btn btn--ghost btn--sm" onClick={() => setAttempt(n => n + 1)}>重试</button>}>{errorMessage(error)}</Alert>}
    {!data && !error && <Loading />}
    {data && (data.claims.length ? <><div className="table-wrap"><table className="table resource-claims"><thead><tr>{['姓名', '手机号', '邮箱', '团队', '首次领取时间', '最近访问时间', '访问次数'].map(column => <th key={column}>{column}</th>)}</tr></thead>
      <tbody>{data.claims.map(row => <tr key={row.user}><td>{row.name}</td><td>{row.phone}</td><td>{row.email}</td><td>{row.teamName || '—'}</td>
        <td>{formatFull(row.firstOpenedAt)}</td><td>{formatFull(row.lastOpenedAt)}</td><td>{row.openCount}</td></tr>)}</tbody></table></div>
      <Pager pagination={{ ...data, hasMore: data.page * data.limit < data.total }} onPage={setPage} /></> : <Empty title="暂无领取记录" />)}
  </Modal>
}

export default function ResourcesAdmin() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [editor, setEditor] = useState(null)
  const [preview, setPreview] = useState(null)
  const [claims, setClaims] = useState(null)
  const [removing, setRemoving] = useState(null)
  const load = useCallback(async () => {
    setError(null)
    try { setItems((await api.listAdminResources()).resources) } catch (err) { setError(err) }
  }, [])
  useEffect(() => { load() }, [load])
  const action = useAction(load)
  const exporting = useClaimExport()
  const toggle = item => action.run('toggle', () => api.updateResource(item._id, { enabled: !item.enabled }), item.enabled ? '资源已下架' : '资源已上架')
  async function remove() {
    if (await action.run('delete', () => api.deleteResource(removing._id), '资源已删除')) setRemoving(null)
  }
  return <Page wide>
    <div className="page-head"><h1 className="ui-h2">参赛资源</h1><div className="row wrap">
      <button className="btn btn--ghost" disabled={!!exporting.busy} onClick={exporting.download}>导出领取记录 CSV</button>
      <button className="btn btn--primary" onClick={() => setEditor(EMPTY)}>新建资源</button></div></div>
    {error && <Alert tone="danger" title="无法加载参赛资源" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert>}
    {!removing && problem(action.error)}{problem(exporting.error)}
    {!items && !error && <Loading />}
    {items && (items.length ? <div className="resource-admin-list">{items.map(item => <article className="card resource-admin-row" key={item._id}>
      <div><div className="resource-meta"><span>{item.provider}</span><span>{item.category || '其他'}</span></div>
        <h2>{item.title}</h2><span className={`badge badge--${item.enabled ? 'confirmed' : 'draft'}`}>{item.enabled ? '已上架' : '已下架'}</span></div>
      <div className="resource-list-detail">
        <span>{item.requireCheckedIn ? '仅现场签到后可领' : '确认参赛后可领'}</span>
        {externalLink(item.redeemUrl) && <a href={externalLink(item.redeemUrl)} target="_blank" rel="noopener noreferrer">{item.redeemUrl} ↗</a>}
      </div>
      <div className="resource-stats"><span>领取人数 <b>{item.uniqueUsers}</b></span><span>访问次数 <b>{item.totalOpens}</b></span></div>
      <div className="row wrap resource-admin-actions">
        <button className="btn btn--ghost btn--sm" onClick={() => setPreview(item)}>预览</button>
        <button className="btn btn--ghost btn--sm" onClick={() => setClaims(item)}>领取明细</button>
        <button className="btn btn--ghost btn--sm" onClick={() => setEditor(item)}>编辑</button>
        <button className="btn btn--ghost btn--sm" disabled={!!action.busy} onClick={() => toggle(item)}>{item.enabled ? '下架' : '上架'}</button>
        {item.uniqueUsers === 0 && <button className="btn btn--quiet btn--sm" disabled={!!action.busy} onClick={() => { action.setError(null); setRemoving(item) }}>删除</button>}</div>
    </article>)}</div> : <Empty title="暂无参赛资源" />)}
    {editor && <ResourceForm item={editor} reload={load} onClose={() => setEditor(null)} />}
    {preview && <Modal title="资源预览" onClose={() => setPreview(null)}><ResourceCard item={preview} preview /></Modal>}
    {claims && <Claims item={claims} onClose={() => setClaims(null)} />}
    <ConfirmDialog open={!!removing} title="删除资源" tone="danger" confirmLabel="删除" busy={!!action.busy} onConfirm={remove} onCancel={() => setRemoving(null)}>
      {problem(action.error)}确定删除「{removing?.title}」？</ConfirmDialog>
  </Page>
}
