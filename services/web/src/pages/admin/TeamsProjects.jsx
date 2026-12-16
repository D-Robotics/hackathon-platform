import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Page } from '../../components/Shell'
import { BoothBadge } from '../../components/Booth'
import { Alert, Badge, Empty, Loading } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as flow from '../../lib/flow'
import { formatDateTime, personName } from '../../lib/format'
import { MAX_TEAM } from '../../lib/project'
import { PROJECT_TONE, TEAM_TONE } from '../../lib/tones'
import { Pager, SearchBox, useFilterParams } from './useApplications'

const PAGE = 20

// A person joins one team and a team has one project, so organisers see them as one list:
// one row per team with its project; the row opens the team page with everything about it.
export function ProjectBadge({ project }) {
  const state = !project ? 'none' : project.ddcPublicationStatus === 'published' ? 'submitted' : 'draft'
  return <>
    <span className={`badge badge--${PROJECT_TONE[state]}`}>{{ none: '未创建', draft: '草稿', submitted: '已提交' }[state]}</span>
    {state === 'submitted' && (!project.ddcGalleryApproved ? <span className="badge badge--pending">待确认公开</span> : <><span className="badge badge--confirmed">已公开</span>{project.ddcGalleryHasUnapprovedChanges && <span className="badge badge--pending">有更新待确认</span>}</>)}
    {project?.ddcExcluded && <> <span className={`badge badge--${PROJECT_TONE.excluded}`}>已移出评审</span></>}
  </>
}
// A submit locks the roster for good; an organiser or captain lock can be undone.
export function TeamBadge({ team }) {
  const state = team.permanentLocked ? 'permanent' : team.complete ? 'manual' : 'open'
  return <span className={`badge badge--${TEAM_TONE[state]}`}>{{ permanent: '已提交锁定', manual: '手动锁定', open: '招募中' }[state]}</span>
}
const STAGES = [['', '全部团队'], ['open', '招募中'], ['locked', '全部已锁定'], ['manual', '手动锁定'], ['permanent', '已提交锁定']]
const WORKS = [['', '全部作品状态'], ['pendingGallery', '待确认公开'], ['galleryApproved', '已公开发布'], ['submitted', '全部已提交'], ['draft', '作品草稿'], ['none', '未创建作品']]

export default function TeamsProjects() {
  const [params, update] = useFilterParams()
  const page = Number(params.get('page')) || 1
  const q = params.get('q') || '', stage = params.get('stage') || '', work = params.get('work') || ''
  const view = params.get('view') === 'unteamed' ? 'unteamed' : 'teams'
  const navigate = useNavigate()
  const { search } = useLocation()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [unteamedTotal, setUnteamedTotal] = useState(null)

  // Each team row carries its project summary (withProject), so one read fills the page.
  const load = useCallback(async () => {
    try {
      const [teams, unteamed] = await Promise.all([flow.teams({ page, limit: PAGE, q, stage, work, withProject: 'true' }), flow.unteamed({ limit: 1 })])
      setData(teams); setUnteamedTotal(unteamed.pagination?.total ?? null); setError(null)
    } catch (e) { setError(e) }
  }, [page, q, stage, work])

  useEffect(() => { load() }, [load])

  const rows = data?.items || []
  const detailPath = t => `/admin/teams/${t._id}${search}`
  return (
    <Page wide>
      <div className="page-head">
        <div><h1 className="ui-h2">团队与作品</h1></div>
      </div>
      <div className="card card--flush">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="团队与选手">
            <button type="button" role="tab" aria-selected={view === 'teams'} onClick={() => update({ view: '', page: '' })}>团队{data?.pagination?.total !== undefined && <em>{data.pagination.total}</em>}</button>
            <button type="button" role="tab" aria-selected={view === 'unteamed'} onClick={() => update({ view: 'unteamed', page: '', q: '', stage: '', work: '' })}>未组队选手{unteamedTotal !== null && <em>{unteamedTotal}</em>}</button>
          </div>
          <span className="toolbar__spacer" />
          {view === 'teams' && <>
            <SearchBox value={q} onChange={value => update({ q: value })} placeholder="搜索队名、成员、学校/单位或招募方向" />
            <select className="select" aria-label="团队状态" value={stage} onChange={e => update({ stage: e.target.value })}>{STAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select className="select" aria-label="作品状态" value={work} onChange={e => update({ work: e.target.value })}>{WORKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </>}
        </div>
        {view === 'unteamed' ? <Unteamed page={page} onPage={p => update({ page: String(p) })} /> : <>
        {error && <div className="card-pad"><Alert tone="danger" title="无法加载团队" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></div>}
        {!data && !error && <Loading />}
        {data && !rows.length && <Empty mark="0" title={q || stage || work ? '没有符合条件的团队' : '还没有团队'}></Empty>}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="table table--stack table--fixed">
              <colgroup><col style={{ width: '22%' }} /><col style={{ width: '11%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '23%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /></colgroup>
              <thead><tr><th>团队</th><th>队长</th><th>人数</th><th>入队申请</th><th>作品</th><th>作品状态</th><th>团队状态</th></tr></thead>
              <tbody>
                {rows.map(t => {
                  const p = t.project
                  return (
                    <tr key={t._id} className="row-open" onClick={e => { if (!e.target.closest('a')) navigate(detailPath(t)) }}>
                      <td className="person wrap" data-label="团队"><div className="row wrap"><Link className="row-open__link" to={detailPath(t)} aria-label={`查看 ${t.name}`}><b>{t.name}</b></Link><BoothBadge booth={t.booth} /></div>{t.prelimGroups?.length === 2 ? <span className="muted small">初审 上:{t.prelimGroups[0]}组 · 下:{t.prelimGroups[1]}组</span> : <span className="clamp">{t.description || '—'}</span>}</td>
                      <td className="clip" data-label="队长">{personName(t.ownerName)}</td>
                      <td className="num" data-label="人数">{t.count} / {MAX_TEAM}</td>
                      <td className="num" data-label="入队申请">{(t.candidates || []).length || '—'}</td>
                      <td className="person wrap" data-label="作品">{p ? <><b>{p.name || '未命名作品'}</b>{(p.updatedAt || p.createdAt) && <span>{p.updatedAt ? `更新于 ${formatDateTime(p.updatedAt)}` : `创建于 ${formatDateTime(p.createdAt)}`}</span>}</> : <span className="muted">—</span>}</td>
                      <td data-label="作品状态"><div className="row"><ProjectBadge project={p} /></div></td>
                      <td data-label="团队状态"><TeamBadge team={t} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager pagination={data?.pagination} onPage={p => update({ page: String(p) })} />
        </>}
      </div>
    </Page>
  )
}

// Confirmed participants still without a team, so organisers can follow up before the deadline.
function Unteamed({ page, onPage }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try { setData(await flow.unteamed({ page, limit: PAGE })); setError(null) } catch (e) { setError(e) }
  }, [page])
  useEffect(() => { load() }, [load])
  const rows = data?.items || []
  return <>
    {error && <div className="card-pad"><Alert tone="danger" title="无法加载未组队选手" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></div>}
    {!data && !error && <Loading />}
    {data && !rows.length && <Empty mark="0" title="所有已确认参赛的选手都已组队" />}
    {rows.length > 0 && (
      <div className="table-wrap">
        <table className="table table--stack table--fixed">
          <colgroup><col style={{ width: '24%' }} /><col style={{ width: '30%' }} /><col style={{ width: '16%' }} /><col style={{ width: '30%' }} /></colgroup>
          <thead><tr><th>选手</th><th>联系方式</th><th>状态</th><th>入队申请</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.user} className="row-open" onClick={e => { if (!e.target.closest('a')) navigate(`/admin/applications/${r.application}`) }}>
                <td className="person" data-label="选手"><Link className="row-open__link" to={`/admin/applications/${r.application}`} aria-label={`查看 ${r.name || r.user} 的报名`}><b>{r.name || r.user}</b></Link><span>{r.org || '—'}</span></td>
                <td className="num" data-label="联系方式">{r.phone || '—'}</td>
                <td data-label="状态"><Badge status={r.status} /></td>
                <td className="clip" data-label="入队申请">{r.appliedTo.length ? `已申请 ${r.appliedTo.join('、')}` : <span className="muted">未申请</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    <Pager pagination={data?.pagination} onPage={onPage} />
  </>
}
