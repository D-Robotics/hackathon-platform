import { PUBLIC_GUIDES_ENABLED } from '../../lib/config'
import { useSession } from '../../session'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Empty, Loading } from '../../components/ui'
import ProjectCard from '../../components/ProjectCard'
import { errorMessage } from '../../lib/api'
import { TRACKS } from '../../lib/project'
import * as ddc from '../../lib/ddc'
import { Pager, useFilterParams } from '../admin/useApplications'


const PAGE_SIZE = 24

export default function Gallery() {
 const { session, access } = useSession()
 const canSubmit = Boolean(session && access && !access.admin && !access.staff && !access.judge && ['confirmed', 'checkedIn'].includes(access.status))
 const [reloadTick, setReloadTick] = useState(0)
 const [params, update] = useFilterParams(), location = useLocation()
 const page = Number(params.get('page')) || 1, q = params.get('q') || '', track = params.get('track') || ''
 const [search, setSearch] = useState(q)
 const [data, setData] = useState(null)
 const [error, setError] = useState(null)

 useEffect(() => setSearch(q), [q])

 useEffect(() => {
  let active = true
  setData(null)
  setError(null)
  ddc.gallery({ page, limit: PAGE_SIZE, ...(q && { q }), ...(track && { track }) }).then(
   result => { if (active) setData(result) },
   reason => { if (active) setError(reason) },
  )
  return () => { active = false }
 }, [page, q, track, reloadTick])

 const retry = () => {
  setReloadTick(tick => tick + 1)
 }

 return <Page wide className="exhibit-page">
  <header className="exhibit-bar">
   <div className="exhibit-bar__lead">
    <h1>作品展厅</h1>

   </div>
   <div className="exhibit-bar__tools">
    <form className="exhibit-search" role="search" onSubmit={e => { e.preventDefault(); update({ q: search.trim() || '', page: '' }) }}>
     <label className="sr-only" htmlFor="gallery-search">搜索作品、团队或技术</label>
     <input id="gallery-search" className="input" placeholder="搜索作品、团队或技术" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
     <button className="btn btn--ghost btn--sm" type="submit">搜索</button>
    </form>
    {PUBLIC_GUIDES_ENABLED && <Link className="btn btn--ghost btn--sm exhibit-guide-btn" to="/project/guide">作品提交指南</Link>}
    {canSubmit && <Link className="btn btn--primary btn--sm" to="/project">提交作品</Link>}
   </div>
  </header>

  <div className="exhibit-subbar">
   <div className="exhibit-filters" aria-label="项目分类">
    {['', ...TRACKS].map(t => <button type="button" key={t} aria-pressed={track === t} onClick={() => update({ track: t, page: '' })}>{t || '全部分类'}</button>)}
   </div>
   {data && <div className="exhibit-count">
    <span>{q || track ? `筛选 ${data.pagination.total} 件` : `${data.pagination.total} 件作品`}</span>
    {(q || track) && <button className="link-btn" onClick={() => update({ q: '', track: '', page: '' })}>清除筛选</button>}
   </div>}
  </div>

  {error && <Alert tone="danger" title="无法加载作品" action={<button className="btn btn--ghost btn--sm" onClick={retry}>重试</button>}>{errorMessage(error)}</Alert>}
  {!data && !error && <Loading />}
  {data && <>
   {data.projects.length ? <>
    <ul className="gallery">{data.projects.map(p => <li key={p._id}><ProjectCard project={p} from={location.pathname + location.search} /></li>)}</ul>
    <Pager pagination={data.pagination} onPage={n => { update({ page: n > 1 ? n : '' }); window.scrollTo(0, 0) }} />
   </> : (q || track) ? <Empty mark="—" title="没有找到相关作品">换个关键词或分类试试。</Empty> : <Empty mark="—" title="暂无公开作品" />}
  </>}
 </Page>
}
