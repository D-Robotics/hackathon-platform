import { useEffect, useState } from 'react'
import { Page } from '../components/Shell'
import { Alert, Empty, Loading, useToast } from '../components/ui'
import { errorMessage } from '../lib/api'
import { listResources, openResource } from '../lib/resources'
import '../styles/resources.css'

function CopyValue({ label, value, monospace = false }) {
  const toast = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      toast(`已复制${label}`)
    } catch {
      toast('复制失败，请选中文字手动复制')
    }
  }
  return <div className="resource-value"><span className="muted small">{label}</span>
    <b>{monospace ? <code>{value}</code> : value || '—'}</b><button type="button" className="btn btn--ghost btn--sm" aria-label={`复制${label}`} disabled={!value} onClick={copy}>复制{label}</button>
  </div>
}

export function externalLink(value) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch { return null }
}

export function ResourceCard({ item, onOpen, preview = false }) {
  const status = item.teamResource ? (item.sharedCode ? '本队已领取' : item.exhausted ? '已领完' : item.needsTeam ? '请先组队' : '可领取') : item.locked ? '签到后可领' : item.claim ? '已前往领取' : '可领取'
  const link = !item.locked && externalLink(item.redeemUrl)
  return <article className="card resource-card">
    <header><div className="resource-meta"><span>{item.provider}</span><span>{item.category || '其他'}</span></div>
      <h2>{item.title}</h2><span className={`badge badge--${item.locked ? 'draft' : item.claim ? 'confirmed' : 'admitted'}`}>{status}</span></header>
    {!!item.badges?.length && <div className="row wrap">{item.badges.map((badge, i) => <span className="badge" key={i}>{badge}</span>)}</div>}
    {item.summary && <p className="resource-lines">{item.summary}</p>}
    {item.validUntil && <p className="muted small">有效期 · {item.validUntil}</p>}
    {item.instructions && <div><h3>领取说明</h3><p className="resource-lines">{item.instructions}</p></div>}
    {!item.locked && item.sharedCode && <CopyValue monospace label="兑换码" value={item.sharedCode} />}
    {item.showVerifyInfo && <p className="muted small">请使用上方的参赛手机号或邮箱完成合作方身份校验。</p>}
    <footer>{item.teamResource ? (item.sharedCode ? null : <button type="button" className="btn btn--primary" disabled={preview || item.exhausted || item.needsTeam} onClick={() => onOpen(item)}>{item.exhausted ? '已领完' : item.needsTeam ? '请先组队' : '为本队领取'}</button>)
      : item.locked ? <button type="button" className="btn btn--ghost" disabled>现场签到后解锁领取</button>
      : preview || !link ? <button type="button" className="btn btn--primary" disabled>前往领取 ↗</button>
      : <a className="btn btn--primary" href={link} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(item)} onAuxClick={e => { if (e.button === 1) onOpen(item) }}>前往领取 ↗</a>}</footer>
  </article>
}

export default function Resources() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [category, setCategory] = useState(null)
  const toast = useToast()
  useEffect(() => {
    let active = true
    setError(null)
    listResources().then(value => { if (active) setData(value) }, err => { if (active) setError(err) })
    return () => { active = false }
  }, [attempt])
  async function open(item) {
    try {
      const { claim, sharedCode } = await openResource(item._id)
      setData(current => ({ ...current, resources: current.resources.map(row => row._id === item._id ? { ...row, claim, ...(sharedCode ? { sharedCode } : {}) } : row) }))
    } catch (err) {
      if (item.teamResource) setAttempt(v => v + 1)
      toast(`领取记录更新失败，${errorMessage(err)}`)
    }
  }
  const items = data?.resources || []
  const categories = [...new Set(items.map(item => item.category || '其他'))]
  const filtered = category === null ? items : items.filter(item => (item.category || '其他') === category)
  return <Page className="participant-ui resource-page">
    <div className="page-head"><h1 className="ui-title">参赛资源</h1></div>
    {error && <Alert tone="danger" title="无法加载参赛资源" action={<button className="btn btn--ghost btn--sm" onClick={() => setAttempt(n => n + 1)}>重试</button>}>{errorMessage(error)}</Alert>}
    {!data && !error && <Loading />}
    {data && <><section className="card resource-verification"><h2>我的核验信息</h2><p className="muted small">本人报名手机号与邮箱用于算力与权益分发中心核验。</p>
      <div className="resource-contacts"><CopyValue label="手机号" value={data.verifyInfo?.phone} /><CopyValue label="邮箱" value={data.verifyInfo?.email} /></div></section>
      {categories.length >= 2 && <nav className="resource-filters" aria-label="资源分类">{[null, ...categories].map(value => <button type="button" key={value === null ? 'all' : 'category-' + value}
        className={`chip ${category === value ? 'active' : ''}`} aria-pressed={category === value} onClick={() => setCategory(value)}>{value ?? '全部'}</button>)}</nav>}
      {filtered.length ? <div className="resource-grid">{filtered.map(item => <ResourceCard key={item._id} item={item} onOpen={open} />)}</div> : <Empty title="暂无参赛资源" />}</>}
  </Page>
}
