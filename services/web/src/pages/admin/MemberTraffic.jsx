import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Loading } from '../../components/ui'
import * as ddc from '../../lib/ddc'
import { errorMessage } from '../../lib/api'
import { formatFull } from '../../lib/format'
import { MemberTable, Note, Section } from './memberParts'
import { Pager } from './useApplications'

export function MemberStatistics({ onRefresh }) {
  const [data, setData] = useState(null), [error, setError] = useState(null), [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    setLoading(true)
    try { setData(await ddc.memberStatistics()); setError(null) } catch (e) { setError(e) } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])
  const metrics = data && [
    ['登录用户', data.loggedInUsers, '按账号去重'],
  ]
  return <section className="member-metrics" aria-label="登录用户统计">
    <h2 className="sr-only">登录用户统计</h2>
    {error && <Alert tone="warn" title="无法刷新登录用户统计">{errorMessage(error)}</Alert>}
    {!data && loading && <span className="muted small" role="status">加载中…</span>}
    {metrics && <dl className="member-metrics__grid">{metrics.map(([label, value, hint]) => <div key={label} title={hint}><dt>{label}</dt><dd className="num">{value.toLocaleString('zh-CN')}</dd></div>)}</dl>}
    <button type="button" className="btn btn--ghost btn--sm member-metrics__refresh" aria-label="刷新统计" disabled={loading} onClick={() => { load(); onRefresh?.() }}>刷新</button>
  </section>
}

export function LoginUsers({ q, refreshVersion }) {
  const [paging, setPaging] = useState({ q, page: 1 })
  const page = paging.q === q ? paging.page : 1
  const [data, setData] = useState(null), [error, setError] = useState(null), [loading, setLoading] = useState(true)
  useEffect(() => {
    let current = true
    setLoading(true)
    ;(async () => {
      try { const result = await ddc.loginUsers({ q, page, limit: 20 }); if (current) { setData(result); setError(null) } }
      catch (e) { if (current) setError(e) }
      finally { if (current) setLoading(false) }
    })()
    return () => { current = false }
  }, [q, page, refreshVersion])
  return <Section label="登录用户">
    {error && <Alert tone="danger" title="无法加载登录用户">{errorMessage(error)}</Alert>}
    {loading && !data && <Loading />}
    {data && <div aria-busy={loading}>
      {data.items.length ? <MemberTable head={['报名状态', '身份', '最近访问']} widths={[148, 144, 192]} rows={data.items}
        cells={p => [<Badge key="status" roleTransfer={p.roleTransfer} status={p.status} />, p.role, <span key="last" className="num">{p.lastSeenAt ? formatFull(p.lastSeenAt) : '上线前已登录'}</span>]} />
        : <Note>{q ? '没有符合条件的登录用户。' : '还没有登录用户。'}</Note>}
      <Pager pagination={data.pagination} onPage={page => setPaging({ q, page })} />
    </div>}
  </Section>
}
