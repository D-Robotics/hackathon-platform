import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Page } from '../../components/Shell'
import { BoothBadge } from '../../components/Booth'
import { ActionButton, Alert, ConfirmDialog, Empty, Field, Loading, Modal, useAction } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { allPages, listOf } from '../../lib/csv'
import * as flow from '../../lib/flow'
import { formatClock, formatFull, personName } from '../../lib/format'
import * as judging from '../../lib/judging'
import { useFilterParams } from './useApplications'
import { GroupBoxes } from './memberParts'
import { PUBLISHED_TONE, ROUND_LABEL, ROUND_TONE, tone } from '../../lib/tones'

const TABS = [['prelimJudges', '初赛评委'], ['prelim', '初赛评分详情'], ['results', '结果与公示']]

async function loadTaskPages() {
  const pageOf = page => judging.tasks({ page, size: 50 })
  const first = await pageOf(1)
  const rest = await Promise.all(Array.from({ length: (first.pages || 1) - 1 }, (_, i) => pageOf(i + 2)))
  return { rows: [first, ...rest].flatMap(p => p.items), workload: first.workload }
}
function useJudgingData() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [updatedAt, setUpdatedAt] = useState(null)
  const sequence = useRef(0)
  const load = useCallback(async () => {
    const request = ++sequence.current
    try {
      const [state, judges, assignments, projects, teams] = await Promise.all([
        flow.state(), listOf(judging.list, 'judges'), listOf(judging.list, 'assignments'), allPages((page, limit) => flow.projects({ page, limit })), allPages((page, limit) => flow.teams({ page, limit })),
      ])
      const { rows, workload } = await loadTaskPages()
      if (request !== sequence.current) return
      setData({ state, judges, assignments, projects, teams, rows, workload }); setError(null); setUpdatedAt(new Date())
    } catch (e) { if (request === sequence.current) setError(e) }
  }, [])
  useEffect(() => { load() }, [load])
  return { data, error, load, updatedAt }
}
// Prelim progress changes while judges score, so those two tabs refresh every minute while visible.
export const JUDGING_REFRESH_MS = 60000
const LIVE_TABS = ['prelimJudges', 'prelim']

export default function JudgingAdmin() {
  const [params, update] = useFilterParams()
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'prelimJudges'
  const { data, error, load, updatedAt } = useJudgingData()
  const { busy, error: actionError, setError: setActionError, run } = useAction(load)
  const live = LIVE_TABS.includes(tab)
  useEffect(() => {
    if (!live) return
    const refresh = () => { if (!document.hidden) load() }
    const timer = setInterval(refresh, JUDGING_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [live, load])
  // Each tab's own filters live in the URL beside ?tab= (state, view, judge), like the other admin lists.
  const ctx = { data, run, busy, actionError, setActionError, reload: load, params, update }
  return (
    <Page wide>
      <div className="page-head"><div><h1 className="ui-h2">评审管理</h1></div>
        <div className="row">{data && <RoundBadges data={data} />}{updatedAt && <span className="muted small num">更新于 {formatClock(updatedAt)}</span>}<button type="button" className="btn btn--ghost btn--sm" onClick={load}>刷新</button></div></div>
      {actionError && <Alert tone="danger" title="操作没有完成">{errorMessage(actionError)}</Alert>}
      <div className="card card--flush">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="评审">
            {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setActionError(null); update({ tab: k === 'prelimJudges' ? '' : k, state: '', view: '', judge: '' }) }}>{label}</button>)}
          </div>
        </div>
        {error && <div className="card-pad"><Alert tone="danger" title="无法加载评审数据" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></div>}
        {!data && !error && <Loading />}
        {data && { prelimJudges: <PrelimJudges {...ctx} />, prelim: <PrelimScores {...ctx} />, results: <Results {...ctx} /> }[tab]}
      </div>
    </Page>
  )
}

const roundStatus = (state, round) => state.rounds?.find(r => r.round === round)?.status || 'open'
function RoundBadges({ data }) {
  const show = [['初赛', roundStatus(data.state, 'prelim')]]
  return <div className="row">{show.map(([name, s]) => <span key={name} className={`badge badge--${tone(ROUND_TONE, s)}`}>{name}{ROUND_LABEL[s]}</span>)}</div>
}

const judgeName = (data, user) => personName(data.workload.find(w => w.judge === user)?.name || data.rows.find(r => r.judge === user)?.judgeName) || user

// --- 评委：授权与邀请 ---

// rows: { key, name, sub, groupLabel, total, done, recused, status: { tone, label } }
function JudgeTable({ rows, taskLabel, onOpen }) {
  if (!rows.length) return <Empty mark="0" title="还没有评委" />
  return (
    <div className="table-wrap">
      <table className="table table--stack table--fixed">
        <colgroup><col style={{ width: '32%' }} /><col style={{ width: '12%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '16%' }} /></colgroup>
        <thead><tr><th>评委</th><th>组别</th><th>{taskLabel}</th><th>已完成</th><th>状态</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.key} className="row-open" onClick={e => { if (!e.target.closest('button')) onOpen(r) }}>
              <td className="person" data-label="评委"><button type="button" className="row-open__btn" onClick={() => onOpen(r)}><b>{r.name}</b></button><span className="mono">{r.sub}</span></td>
              <td data-label="组别">{r.groupLabel}</td>
              <td className="num" data-label={taskLabel}>{r.total}</td>
              <td className="num" data-label="已完成">{r.done}</td>
              <td data-label="状态"><span className={`badge badge--${r.status.tone}`}>{r.status.label}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Edit or remove one judge; an action that is not allowed stays visible, greyed.
// deleteReason: why 删除 is greyed (read to screen readers), or '' when allowed.
function JudgeEditor({ title, deleteTitle = title, sub, busy, error, children, canSave, onSave, deleteReason = '', onDelete, onClose, dirty = false }) {
  const [deleting, setDeleting] = useState(false)
  if (deleting) return (
    <ConfirmDialog open title={`删除评委 ${deleteTitle}？`} confirmLabel="删除" tone="danger" busy={busy} onConfirm={onDelete} onCancel={() => setDeleting(false)}>
    </ConfirmDialog>
  )
  return (
    <Modal title={title} onClose={onClose} busy={busy} dirty={dirty} onSave={onSave} saveDisabled={!canSave} actions={<>
      <ActionButton hideReason className="btn btn--danger" disabled={busy} reason={deleteReason} onClick={() => setDeleting(true)}>删除</ActionButton>
      <button type="button" className="btn btn--primary" disabled={busy || !canSave} onClick={onSave}>保存</button>
    </>}>
      {sub && <p className="mono small muted">{sub}</p>}
      {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
      {children}
    </Modal>
  )
}

function PrelimJudges({ data, run, busy, actionError, setActionError }) {
  // Group changes and deletion only before the judge has any task (the page is organisers-only).
  const [invites, setInvites] = useState(null)
  const loadInvites = useCallback(() => allPages((page, limit) => judging.invitations({ status: 'pending', page, limit }), 'invitations').then(setInvites, () => setInvites([])), [])
  useEffect(() => { loadInvites() }, [loadInvites])
  const [open, setOpen] = useState(null)
  const [group, setGroup] = useState('A')
  const counts = judging.GROUPS.map(g => [g, data.judges.filter(j => j.group === g).length])
  const tourSummary = judging.GROUPS.map(g => {
    const first = (data.teams || []).filter(t => t.prelimGroups?.[0] === g && t.booth?.code).sort((a, b) => judging.compareBooth({ booth: a.booth, snapshot: a }, { booth: b.booth, snapshot: b }))
    const second = (data.teams || []).filter(t => t.prelimGroups?.[1] === g && t.booth?.code).sort((a, b) => judging.compareBooth({ booth: a.booth, snapshot: a }, { booth: b.booth, snapshot: b }))
    const span = list => list.length ? `${list[0].booth.zone ? list[0].booth.zone + ' ' : ''}${list[0].booth.code}–${list[list.length - 1].booth.code}（${list.length}队）` : ''
    return { g, total: first.length + second.length, first: span(first), second: span(second) }
  })
  const hasTour = tourSummary.some(t => t.total > 0)
  const rows = [...data.judges].sort((a, b) => a.group.localeCompare(b.group) || (a.groupOrder ?? 999) - (b.groupOrder ?? 999) || judgeName(data, a.user).localeCompare(judgeName(data, b.user), 'zh')).map(j => {
    const w = data.workload.find(x => x.judge === j.user && x.round === 'prelim')
    const tour = tourSummary.find(t => t.g === j.group)
    return { key: j.user, kind: 'judge', user: j.user, group: j.group, name: j.name || judgeName(data, j.user), sub: j.user, groupLabel: `${j.group} 组`, total: w?.total || (tour?.total ? `预设 ${tour.total}` : 0), done: w?.complete || 0, status: { tone: 'confirmed', label: '已授权' } }
  })
  const pending = (invites || []).map(i => ({ key: 'invite:' + i._id, kind: 'invite', invite: i, name: i.recipientLabel || i.email, sub: `${formatFull(i.expiresAt)} 前有效`, groupLabel: `${i.group} 组`, total: '—', done: '—', status: { tone: 'pending', label: '待认领' } }))
  const openRow = r => { setGroup(r.group || 'A'); setOpen(r) }
  const close = () => setOpen(null)
  const changed = open && group !== open.group
  return <>
    <div className="toolbar">
      {/* Green once a group has the 4 judges a project assignment takes from it. */}
      <div className="row">{counts.map(([g, n]) => <span key={g} className={`badge ${n >= 4 ? 'badge--confirmed' : 'badge--draft'}`} title={n >= 4 ? '人数够，可以分配作品' : '每组至少 4 位评委才能分配作品'}>{g} 组 {n} 人{n < 4 ? ' · 未满 4 人' : ''}</span>)}</div>
      <span className="toolbar__spacer" />
      <Link className="btn btn--primary btn--sm" to="/admin/members?tab=invites">成员与邀请</Link>
    </div>
    {hasTour && (
      <div className="card-pad" style={{ borderBottom: '1px solid var(--border, #e5e7eb)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
        {tourSummary.map(t => (
          <div key={t.g} className="stack-xs" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--surface-muted, #f8fafc)', border: '1px solid var(--border, #e5e7eb)' }}>
            <div className="row wrap"><b>{t.g} 组（{counts.find(([k]) => k === t.g)?.[1] || 0} 人）</b><span className="muted small">共 {t.total} 队</span></div>
            <div className="small">上半场：{t.first || '—'}</div>
            <div className="small">下半场：{t.second || '—'}</div>
          </div>
        ))}
      </div>
    )}
    <JudgeTable rows={[...rows, ...pending]} taskLabel="初赛任务" onOpen={openRow} />
    {open?.kind === 'judge' && (
      <JudgeEditor dirty={!!changed} title={`编辑初审评委 · ${open.name}`} deleteTitle={open.name} sub={open.user} busy={!!busy} error={actionError}
        canSave={changed && !open.total}
        onSave={async () => { const ok = await run('role', () => judging.assignRole(open.user, group), '评委资料已保存'); if (ok) close(); return ok }}
        deleteReason={open.total > 0 ? '已有初赛评审任务' : ''}
        onDelete={async () => { if (await run('remove', () => judging.removeRole(open.user), '评委已删除')) close() }}
        onClose={close}>
        <GroupBoxes name="judging-judge-group" value={group} disabled={open.total > 0} onChange={setGroup} />
      </JudgeEditor>
    )}
    {open?.kind === 'invite' && (
      <ConfirmDialog open title={`撤销给 ${open.invite.recipientLabel || open.invite.email} 的邀请？`} confirmLabel="撤销邀请" tone="danger" busy={!!busy}
        onConfirm={async () => { if (await run('revoke', () => judging.revokeInvitation(open.invite._id), '邀请已撤销')) { close(); loadInvites() } }} onCancel={close}>
      </ConfirmDialog>
    )}
  </>
}

function PrelimLockNotice() {
  return <div className="card-pad"><Alert tone="info" title="初赛已锁定" /></div>
}

// --- 初赛评分详情：一行一件作品，点开看每位评委的评分 ---
const PRELIM_FILTERS = [['', '全部'], ['unassigned', '未分配'], ['scoring', '评审中'], ['done', '已评完'], ['excluded', '已移出']]
const mean = list => (list.length ? Math.round(list.reduce((t, x) => t + x, 0) / list.length * 10) / 10 : null)

function PrelimScores({ data, run, busy, actionError, setActionError, params, update }) {
  const filter = PRELIM_FILTERS.some(([k]) => k === params.get('state')) ? params.get('state') : ''
  const [openId, setOpenId] = useState(null)
  // Unassigned projects can be ticked and assigned together (批量分配).
  const [picked, setPicked] = useState([])
  const [batch, setBatch] = useState(false)
  const closed = roundStatus(data.state, 'prelim') === 'closed'
  const teamOf = id => (data.teams || []).find(t => t._id === id)
  const teamName = id => teamOf(id)?.name || '—'
  const byAverage = params.get('sort') === 'average'
  const toggleSort = () => update({ sort: byAverage ? '' : 'average' })
  const items = data.projects.filter(p => p.ddcPublicationStatus === 'published').map(p => {
    const a = data.assignments.find(x => x.round === 'prelim' && x.project === p._id)
    const t = teamOf(p.team)
    const booth = a?.booth || t?.booth || null
    const prelimGroups = t?.prelimGroups || null
    const rows = data.rows.filter(r => r.round === 'prelim' && r.project === p._id)
    const finished = rows.filter(r => r.status === 'submitted').length
    const state = p.ddcExcluded ? 'excluded' : !a ? 'unassigned' : finished === rows.length && rows.length ? 'done' : 'scoring'
    return { p, a, booth, prelimGroups, rows, finished, state, avg: mean(rows
      .filter(r => ['submitted', 'draft'].includes(r.status) && r.score?.scores?.some(Number.isFinite))
      .map(r => judging.total(r.score.scores.filter(Number.isFinite)))) }
  }).sort((x, y) => (x.booth || y.booth ? judging.compareBooth({ booth: x.booth, snapshot: x.p }, { booth: y.booth, snapshot: y.p }) : 0))
  if (byAverage) items.sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1))
  const placedTeams = [...(data.teams || [])].filter(t => t.booth?.code).sort((a, b) => judging.compareBooth({ booth: a.booth, snapshot: a }, { booth: b.booth, snapshot: b }))
  const shown = items.filter(x => !filter || x.state === filter)
  const STATE = { unassigned: ['draft', '未分配'], scoring: ['review', '评审中'], done: ['confirmed', '已评完'], excluded: ['rejected', '已移出'] }
  const open = items.find(x => x.p._id === openId)
  const pickable = shown.filter(x => x.state === 'unassigned').map(x => x.p._id)
  const chosen = picked.filter(id => items.some(x => x.p._id === id && x.state === 'unassigned'))
  const allPicked = pickable.length > 0 && pickable.every(id => chosen.includes(id))
  const toggle = (id, on) => setPicked(list => (on ? [...new Set([...list, id])] : list.filter(x => x !== id)))
  return <>
    {closed && <PrelimLockNotice />}
    {!items.length ? <>
      <Empty mark="0" title="还没有已提交的作品" />
      {placedTeams.length > 0 && <BoothTourPlanTable teams={placedTeams} projects={data.projects} assignments={data.assignments} defaultOpen />}
    </> : <>
    <div className="toolbar">
      <div className="tabs" role="tablist" aria-label="评审状态">
        {PRELIM_FILTERS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => update({ state: k })}>{label}<em>{items.filter(x => !k || x.state === k).length}</em></button>)}
      </div>
      <span className="toolbar__spacer" />
      <button type="button" className="btn btn--ghost btn--sm" onClick={toggleSort}>{byAverage ? '按座位编号排序' : '按平均分降序'}</button>
      {!closed && <ActionButton hideReason className="btn btn--primary btn--sm" disabled={!!busy} reason={chosen.length ? '' : '先勾选未分配的作品'} onClick={() => { setActionError(null); setBatch(true) }}>批量分配{chosen.length ? `（${chosen.length}）` : ''}</ActionButton>}
    </div>
    {!shown.length ? <Empty mark="0">没有符合条件的作品。</Empty> : (
      <div className="table-wrap">
        <table className="table table--stack table--fixed">
          <colgroup>{!closed && <col style={{ width: 52 }} />}<col style={{ width: '36%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '22%' }} /></colgroup>
          <thead><tr>{!closed && <th><input type="checkbox" aria-label="全选未分配的作品" checked={allPicked} disabled={!pickable.length} onChange={e => setPicked(list => (e.target.checked ? [...new Set([...list, ...pickable])] : list.filter(id => !pickable.includes(id))))} /></th>}<th>作品</th><th>评审组</th><th>进度</th><th aria-sort={byAverage ? 'descending' : 'none'}><button type="button" className="btn btn--quiet btn--sm" onClick={toggleSort} title={byAverage ? '切换为座位编号排序' : '按平均分从高到低排序'}>平均分{byAverage ? ' ↓' : ' ↕'}</button><small className="muted">含暂存</small></th><th>状态</th></tr></thead>
          <tbody>
            {shown.map(x => (
              <tr key={x.p._id} className="row-open" onClick={e => { if (!e.target.closest('button, input')) setOpenId(x.p._id) }}>
                {!closed && <td data-label="选择"><input type="checkbox" aria-label={`选择 ${x.p.name}`} disabled={x.state !== 'unassigned'} checked={chosen.includes(x.p._id)} onChange={e => toggle(x.p._id, e.target.checked)} /></td>}
                <td className="person" data-label="作品"><div className="row wrap"><BoothBadge booth={x.booth} /><button type="button" className="row-open__btn" onClick={() => setOpenId(x.p._id)}><b>{x.p.name}</b></button></div><span>{teamName(x.p.team)}</span></td>
                <td data-label="评审组">{x.a ? <><b>{x.a.groups.join(' + ')}</b><small className="muted" style={{ display: 'block' }}>上:{x.a.groups[0]} · 下:{x.a.groups[1]}</small></> : x.prelimGroups?.length === 2 ? <span className="muted small">预设 上:{x.prelimGroups[0]} / 下:{x.prelimGroups[1]}</span> : '—'}</td>
                <td className="num" data-label="进度">{x.a ? `${x.finished} / ${x.rows.length}` : '—'}</td>
                <td className="num" data-label="平均分">{x.avg ?? '—'}</td>
                <td data-label="状态"><span className={`badge badge--${STATE[x.state][0]}`}>{STATE[x.state][1]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    <div className="table-foot"><span>共 {shown.length} 件{chosen.length > 0 && ` · 已选 ${chosen.length} 件未分配作品`}</span></div>
    {placedTeams.length > 0 && <BoothTourPlanTable teams={placedTeams} projects={data.projects} assignments={data.assignments} />}
    {batch && <BatchAssignDialog projects={items.filter(x => chosen.includes(x.p._id)).map(x => x.p)} data={data} busy={!!busy} error={actionError} onCancel={() => setBatch(false)}
      onDone={async assignments => { if (await run('assignBatch', () => judging.assignProjects(assignments), `已分配 ${assignments.length} 件作品的初赛评审`)) { setBatch(false); setPicked([]) } }} />}
    {open && <PrelimProject item={open} team={teamName(open.p.team)} data={data} closed={closed} run={run} busy={!!busy} error={actionError} onClose={() => setOpenId(null)} />}
    </>}
  </>
}

function PrelimProject({ item, team, data, closed, run, busy, error, onClose }) {
  const locked = closed ? '初赛已锁定' : ''
  const { p, a, rows } = item
  const [action, setAction] = useState(null)
  const [replacement, setReplacement] = useState('')
  const done = async (fn, message) => { if (await run(action.kind, fn, message)) setAction(null) }
  const criteria = data.state.criteria || []
  if (action?.kind === 'assign') return <AssignDialog project={p} data={data} busy={busy} onCancel={() => setAction(null)} onDone={groups => done(() => judging.assignProject(p._id, groups), '已分配初赛评审，作品内容已锁定')} />
  if (['exclude', 'restore'].includes(action?.kind)) return <ReasonDialog title={action.kind === 'exclude' ? `移出评审 · ${p.name}` : `恢复参评 · ${p.name}`} label={action.kind === 'exclude' ? '移出' : '恢复'} tone={action.kind === 'exclude' ? 'danger' : 'primary'} busy={busy} onCancel={() => setAction(null)} onDone={reason => done(() => judging.excludeProject(p._id, action.kind === 'exclude', reason), action.kind === 'exclude' ? '已移出评审' : '已恢复参评')} />
  if (action?.kind === 'replace') {
    const candidates = data.judges.filter(j => j.group === action.row.group && !rows.some(r => r.judge === j.user))
    return <ReasonDialog title={`替换 ${personName(action.row.judgeName)}`} label="替换" busy={busy} ready={!!replacement} onCancel={() => setAction(null)}
      extra={<Field label={`同组（${action.row.group} 组）替补评委`} required><select className="select" value={replacement} onChange={e => setReplacement(e.target.value)}><option value="">请选择</option>{candidates.map(j => <option key={j.user} value={j.user}>{judgeName(data, j.user)}</option>)}</select></Field>}
      onDone={reason => done(() => judging.replaceJudge(p._id, action.row.judge, replacement, reason), '已替换评委')} />
  }
  if (action?.kind === 'reopen') return <ReasonDialog title={`重开 ${personName(action.row.judgeName)} 的评分`} label="重开" busy={busy} onCancel={() => setAction(null)} onDone={reason => done(() => judging.reopenScore(p._id, action.row.judge, reason), '评分已重开')} />

  return (
    <Modal wide title={p.name} onClose={onClose} actions={<>
      {!a && !p.ddcExcluded && <><ActionButton hideReason className="btn btn--quiet" disabled={busy} reason={locked} onClick={() => setAction({ kind: 'exclude' })}>移出评审</ActionButton><ActionButton hideReason className="btn btn--primary" disabled={busy} reason={locked} onClick={() => setAction({ kind: 'assign' })}>分配评审</ActionButton></>}
      {p.ddcExcluded && <ActionButton hideReason className="btn btn--ghost" disabled={busy} reason={locked} onClick={() => setAction({ kind: 'restore' })}>恢复参评</ActionButton>}
    </>}>
      <div className="row wrap"><BoothBadge booth={item.booth} /><span className="muted small">{team}{a ? ` · 上半场 ${a.groups[0]} 组 / 下半场 ${a.groups[1]} 组` : item.prelimGroups?.length === 2 ? ` · 预设 上半场 ${item.prelimGroups[0]} 组 / 下半场 ${item.prelimGroups[1]} 组` : ''}</span></div>
      {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
      {p.ddcExcluded && <Alert tone="warn" title="已移出评审">{p.ddcExclusionReason}</Alert>}
      {a && <>
        <ScoreSummary items={[['已完成', `${item.finished} / ${rows.length}`], ['平均分', item.avg ?? '—'], ['最高', bounds(rows, 'max')], ['最低', bounds(rows, 'min')]]} />
        <ScoreTable criteria={criteria} rows={rows.map(r => ({
          key: r.judge, name: personName(r.judgeName), tag: `${r.group} 组`, status: r.status, scores: r.score?.scores, comment: r.status === 'recused' ? '' : r.score?.comment,
          actions: <>
            {r.status === 'submitted' && <ActionButton hideReason className="btn btn--quiet btn--sm" disabled={busy} reason={locked} onClick={() => setAction({ kind: 'reopen', row: r })}>重开</ActionButton>}
            {r.status !== 'submitted' && !r.score?.reopenReason && <ActionButton hideReason className="btn btn--quiet btn--sm" disabled={busy} reason={locked} onClick={() => { setReplacement(''); setAction({ kind: 'replace', row: r }) }}>替换</ActionButton>}
          </>,
        }))} />
      </>}
    </Modal>
  )
}

const bounds = (rows, kind) => {
  const totals = rows.filter(r => r.status === 'submitted').map(r => judging.total(r.score.scores))
  return totals.length ? Math[kind](...totals) : '—'
}
function ScoreSummary({ items }) {
  return <dl className="score-summary">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
}

// One judge per row: who (with group), status, the five criteria, the total and the
// comment, so everything a judge gave reads across one row.
// Long comments show two lines; 展开 appears only when the text is actually cut off.
function Clamped({ text }) {
  const ref = useRef(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text])
  return <>
    <div ref={ref} className={open ? undefined : 'clamp'}>{text}</div>
    {(cut || open) && <button type="button" className="link-btn score-table__more" onClick={() => setOpen(o => !o)}>{open ? '收起' : '展开'}</button>}
  </>
}

// Score columns share one width: the widest header among the criteria and 总分 (CJK ≈ 13px, Latin ≈ 8px).
const headerWidth = name => Math.max(64, [...name].reduce((t, ch) => t + (/[\x00-\x7f]/.test(ch) ? 8 : 13), 0) + 28)
function ScoreTable({ criteria, rows, comments = true, labels = judging.SCORE_STATUS, tones = judging.SCORE_TONE }) {
  const scoreWidth = Math.max(headerWidth('总分'), ...criteria.map(c => headerWidth(c.name)))
  return (
    <div className="table-wrap">
      <table className="table score-table">
        <colgroup><col className="score-table__who" /><col className="score-table__status" />{criteria.map(c => <col key={c.name} style={{ width: scoreWidth }} />)}<col style={{ width: scoreWidth }} />{comments && <col />}<col className="score-table__act" /></colgroup>
        <thead><tr>
          <th>评委</th><th>状态</th>
          {criteria.map(c => <th key={c.name} title={`${c.name}（满分 ${c.max}）`}>{c.name}<small>满分 {c.max}</small></th>)}
          <th>总分<small>满分 100</small></th>{comments && <th>评语</th>}<th />
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.key} className={r.onOpen ? 'row-open' : undefined} onClick={r.onOpen ? e => { if (!e.target.closest('button')) r.onOpen() } : undefined}>
                <td className="score-table__who-cell"><b>{r.name}</b>{r.tag && <span className="tag">{r.tag}</span>}{r.sub && <small>{r.sub}</small>}</td>
                <td><span className={`badge badge--${tones[r.status]}`}>{labels[r.status]}</span></td>
                {criteria.map((c, i) => <td key={c.name} className="num">{r.scores?.[i] ?? '—'}</td>)}
                <td className="num score-table__total">{r.scores?.length === criteria.length && r.scores.every(Number.isInteger) ? judging.total(r.scores) : '—'}</td>
                {comments && <td className="score-table__comment">{r.comment ? <Clamped text={r.comment} /> : <span className="muted">—</span>}</td>}
                <td className="actions">{r.actions}</td>
              </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BoothTourPlanTable({ teams, projects, assignments, defaultOpen = false }) {
  return (
    <details className="card-pad" open={defaultOpen} style={{ borderTop: '1px solid var(--border, #e5e7eb)' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>展位座位号与初审错峰巡展排期总表（{teams.length} 支队伍）</summary>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="table table--stack">
          <thead><tr><th>展位</th><th>团队</th><th>作品</th><th>上半场评委组</th><th>下半场评委组</th><th>作品状态</th></tr></thead>
          <tbody>
            {teams.map(t => {
              const p = (projects || []).find(x => String(x.team) === String(t._id))
              const a = p && (assignments || []).find(x => x.round === 'prelim' && x.project === p._id)
              const g1 = a?.groups?.[0] || t.prelimGroups?.[0] || '—'
              const g2 = a?.groups?.[1] || t.prelimGroups?.[1] || '—'
              const st = a ? ['confirmed', '已分配初评'] : p?.ddcPublicationStatus === 'published' ? ['admitted', '已提交待分配'] : p ? ['pending', '草稿编写中'] : ['draft', '未创建作品']
              return (
                <tr key={t._id}>
                  <td data-label="展位"><BoothBadge booth={t.booth} /></td>
                  <td data-label="团队"><b>{t.name}</b></td>
                  <td data-label="作品">{p?.name || <span className="muted">—</span>}</td>
                  <td data-label="上半场评委组">{g1 !== '—' ? `${g1} 组` : '—'}</td>
                  <td data-label="下半场评委组">{g2 !== '—' ? `${g2} 组` : '—'}</td>
                  <td data-label="作品状态"><span className={`badge badge--${st[0]}`}>{st[1]}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function AssignDialog({ project, data, busy, onCancel, onDone }) {
  const ready = judging.GROUPS.filter(g => data.judges.filter(j => j.group === g).length >= 4)
  const preset = (data.teams || []).find(t => t._id === project.team)?.prelimGroups?.filter(g => ready.includes(g))
  const [groups, setGroups] = useState(preset?.length === 2 ? preset : ready.slice(0, 2))
  const toggle = g => setGroups(s => (s.includes(g) ? s.filter(x => x !== g) : [...s, g].slice(-2)))
  return (
    <ConfirmDialog open title={`分配初赛 · ${project.name}`} confirmLabel="分配" busy={busy} confirmDisabled={groups.length !== 2} onConfirm={() => onDone(groups)} onCancel={onCancel}>
      {ready.length < 2 && <Alert tone="warn" title="评委不够" />}
      {preset?.length === 2 && <p className="muted small">按展位预设：上半场 {preset[0]} 组 · 下半场 {preset[1]} 组</p>}
      <div className="row">{judging.GROUPS.map(g => <label key={g} className="check"><input type="checkbox" checked={groups.includes(g)} disabled={!ready.includes(g)} onChange={() => toggle(g)} /><span>{g} 组（{data.judges.filter(j => j.group === g).length} 人）</span></label>)}</div>
    </ConfirmDialog>
  )
}

// 批量分配: preset booth tour groups when available, rotated evenly, or the same two groups.
function BatchAssignDialog({ projects, data, busy, error, onCancel, onDone }) {
  const ready = judging.GROUPS.filter(g => data.judges.filter(j => j.group === g).length >= 4)
  const presetFor = p => {
    const pg = (data.teams || []).find(t => t._id === p.team)?.prelimGroups
    return pg?.length === 2 && pg.every(g => ready.includes(g)) ? [pg[0], pg[1]] : null
  }
  const hasPreset = projects.length > 0 && projects.every(p => !!presetFor(p))
  const [mode, setMode] = useState(hasPreset ? 'preset' : 'rotate')
  const [groups, setGroups] = useState(ready.slice(0, 2))
  const toggle = g => setGroups(s => (s.includes(g) ? s.filter(x => x !== g) : [...s, g].slice(-2)))
  const counts = {}
  for (const a of data.assignments) if (a.round === 'prelim') for (const g of a.groups || []) counts[g] = (counts[g] || 0) + 1
  const pairs = mode === 'preset' && hasPreset ? projects.map(p => presetFor(p)) : mode === 'rotate' ? judging.rotateGroups(ready, counts, projects.length) : projects.map(() => [...groups].sort())
  const after = { ...counts }
  for (const pair of pairs) for (const g of pair) after[g] = (after[g] || 0) + 1
  const ok = ready.length >= 2 && (mode === 'preset' ? hasPreset : mode === 'rotate' || groups.length === 2)
  return (
    <ConfirmDialog open title={`批量分配初赛 · ${projects.length} 件作品`} confirmLabel={`分配 ${projects.length} 件`} busy={busy} confirmDisabled={!ok}
      onConfirm={() => onDone(projects.map((p, i) => ({ projectId: p._id, groups: pairs[i] })))} onCancel={onCancel}>
      {ready.length < 2 && <Alert tone="warn" title="评委不够" />}
      <fieldset className="field">
        <legend className="field__label">分组方式</legend>
        <div className="row wrap" role="radiogroup" aria-label="分组方式">
          {hasPreset && <label className="check"><input type="radio" name="batch-mode" checked={mode === 'preset'} onChange={() => setMode('preset')} /><span>按展位错峰巡展表分配（推荐）</span></label>}
          <label className="check"><input type="radio" name="batch-mode" checked={mode === 'rotate'} onChange={() => setMode('rotate')} /><span>自动轮换，各组作品数均衡</span></label>
          <label className="check"><input type="radio" name="batch-mode" checked={mode === 'fixed'} onChange={() => setMode('fixed')} /><span>全部分给同样两组</span></label>
        </div>
      </fieldset>
      {mode === 'fixed' && <fieldset className="field">
        <legend className="field__label">评委组（选两个）</legend>
        <div className="row">{judging.GROUPS.map(g => <label key={g} className="check"><input type="checkbox" checked={groups.includes(g)} disabled={!ready.includes(g)} onChange={() => toggle(g)} /><span>{g} 组（{data.judges.filter(j => j.group === g).length} 人）</span></label>)}</div>
      </fieldset>}
      {ok && <p className="muted small">分配后各组作品数：{ready.map(g => `${g} 组 ${after[g] || 0} 件`).join('，')}</p>}
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
    </ConfirmDialog>
  )
}

function ReasonDialog({ title, label, busy, onCancel, onDone, tone = 'primary', extra, ready = true }) {
  const [reason, setReason] = useState('')
  return (
    <ConfirmDialog open title={title} confirmLabel={label} tone={tone} busy={busy} confirmDisabled={!reason.trim() || !ready} onConfirm={() => onDone(reason.trim())} onCancel={onCancel}>
      {extra}
      <Field label="原因" required count={reason.length} max={1000}><textarea className="textarea" value={reason} maxLength={1000} onChange={e => setReason(e.target.value)} /></Field>
    </ConfirmDialog>
  )
}


// --- 结果与公示 ---
function Results({ data, run, busy }) {
  const [fields, setFields] = useState({ showRank: true, showScore: true })
  const [results, setResults] = useState(null)
  const [pub, setPub] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const request = useRef(0)
  const load = useCallback(async () => {
    const n = ++request.current
    setLoading(true); setError(null)
    try {
      const [prelim, p] = await Promise.all([listOf(judging.list, 'results/prelim'), judging.publication()])
      if (n === request.current) { setResults(prelim); setPub(p); setFields({ showRank: p.publicFields?.showRank !== false, showScore: p.publicFields?.showScore !== false }) }
    } catch (e) { if (n === request.current) setError(e) }
    finally { if (n === request.current) setLoading(false) }
  }, [])
  useEffect(() => { load(); return () => { request.current++ } }, [load, data])
  const after = async (name, fn, message) => { const ok = await run(name, fn, message); if (ok) { setDialog(null); await load() } }
  const failure = error && <div className="card-pad"><Alert tone="danger" title={results && pub ? '刷新失败，显示的是上次的结果' : '无法加载结果与公示'} action={<button type="button" className="btn btn--ghost btn--sm" onClick={load} disabled={loading}>重试</button>}>{errorMessage(error)}</Alert></div>
  if (!results || !pub) return failure || <Loading />
  const round = 'prelim', rows = results, closed = roundStatus(data.state, round) === 'closed'
  const complete = rows.length > 0 && rows.every(r => r.complete)
  const published = pub.published && pub.round === round
  return <>
    {failure}
    <div className="card-pad stack">
      <section className="card stack-sm">
        <div className="row"><b>初赛</b><span className={`badge badge--${ROUND_TONE[closed ? 'closed' : 'open']}`}>{ROUND_LABEL[closed ? 'closed' : 'open']}</span>{published && <span className={`badge badge--${PUBLISHED_TONE.true}`}>已公示</span>}</div>
        <p className="muted small">{rows.length} 件作品，{rows.filter(r => r.complete).length} 件评分完整</p>
        {closed && <div className="row">
          {Object.entries({ showRank: '公开显示名次', showScore: '公开显示总分' }).map(([key, label]) =>
            <label key={key}><input type="checkbox" checked={fields[key]} disabled={!!busy || loading}
              onChange={e => setFields({ ...fields, [key]: e.target.checked })} /> {label}</label>)}
        </div>}
        <div className="row">
          {!closed && <ActionButton hideReason className="btn btn--primary btn--sm" disabled={!!busy} reason={complete ? '' : rows.length ? '还有作品评分不完整' : '还没有可锁定的评分'} onClick={() => setDialog({ kind: 'close', round })}>锁定初赛</ActionButton>}
          {closed && !published && <button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => setDialog({ kind: 'open', round })}>重开</button>}
          {closed && complete && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy || loading} onClick={() => setDialog({ kind: 'publish', round })}>{published ? '更新公示设置' : '公示结果'}</button>}
          {published && <button type="button" className="btn btn--danger btn--sm" disabled={!!busy} onClick={() => setDialog({ kind: 'withdraw', round })}>撤回公示</button>}
        </div>
      </section>
      {published && <Alert tone="ok" title="正在公示初赛结果">{formatFull(pub.publishedAt)} 发布</Alert>}
    </div>
    {results.length > 0 && <div className="table-wrap">
        <table className="table table--stack table--results">
          <caption className="table-caption">初赛结果 · 去最高最低分取均分</caption>
          <colgroup><col style={{ width: '8%' }} /><col style={{ width: '32%' }} /><col style={{ width: '32%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /></colgroup>
          <thead><tr><th>名次</th><th>作品</th><th>各组均分</th><th>总分</th><th>完整</th></tr></thead>
          <tbody>
            {results.map(r => (
              <tr key={r.project}>
                <td className="num" data-label="名次">{r.rank ?? '—'}</td><td className="wrap" data-label="作品">{r.name}</td>
                <td className="small" data-label="各组均分">{r.groups.map(g => `${g.group}：${g.mean == null ? '—' : Math.round(g.mean * 100) / 100}（${g.count}/${g.required}）`).join('；')}</td>
                <td className="num" data-label="总分">{r.total ?? '—'}</td>
                <td data-label="完整">{r.complete ? '完整' : '缺分'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    {dialog?.kind === 'close' && <ConfirmDialog open title={`锁定初赛？`} confirmLabel="锁定" busy={!!busy} onConfirm={() => after('close', () => judging.closeRound(dialog.round), '已锁定')} onCancel={() => setDialog(null)} />}
    {dialog?.kind === 'open' && <ReasonDialog title={`重开初赛`} label="重开" busy={!!busy} onCancel={() => setDialog(null)} onDone={reason => after('open', () => judging.openRound(dialog.round, reason), '已重开')} />}
    {['publish', 'withdraw'].includes(dialog?.kind) && <ConfirmDialog open title={dialog.kind === 'publish' ? '公示结果？' : '撤回公示？'} confirmLabel={dialog.kind === 'publish' ? '公示' : '撤回'} tone={dialog.kind === 'publish' ? 'primary' : 'danger'} busy={!!busy}
      onConfirm={() => after('publish', () => judging.publish(dialog.round, dialog.kind === 'publish', pub.version || 0, dialog.kind === 'publish' ? fields : pub.publicFields), dialog.kind === 'publish' ? '结果已公示' : '公示已撤回')} onCancel={() => setDialog(null)}>
    </ConfirmDialog>}
  </>
}

