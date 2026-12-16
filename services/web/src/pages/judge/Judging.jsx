import { useSession } from '../../session'
import ProjectReadme from '../../components/ProjectReadme'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BoothBadge } from '../../components/Booth'
import { BaselineCompare } from '../../components/BaselineCompare'
import { Page } from '../../components/Shell'
import { Alert, ConfirmDialog, Empty, Field, LeaveGuard, Loading, Modal, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as flow from '../../lib/flow'
import { formatFull } from '../../lib/format'
import { listOf } from '../../lib/csv'
import * as judging from '../../lib/judging'
import { LABELS, formatSize } from '../../lib/project'

// Judges: preliminary tasks assigned to me, and the scoring page for one project.
function useJudgeData() {
  const { session, access } = useSession()
  const token = session?.token
  const judgeAccess = access?.judge
  const sequence = useRef(0)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    const request = ++sequence.current
    if (judgeAccess === false) {
      setError(null)
      setData({ state: { role: null }, assignments: [], scores: [] })
      return
    }
    try {
      const [state, assignments, scores] = await Promise.all([flow.state(), listOf(judging.list, 'assignments'), listOf(judging.list, 'scores')])
      if (request !== sequence.current) return
      setData({ state, assignments: assignments.filter(a => a.round === 'prelim'), scores }); setError(null)
    } catch (e) {
      if (request !== sequence.current) return
      // Accounts that are neither judges nor approved participants are refused by event-flow.
      if (e.code === 'FORBIDDEN') { setError(null); setData({ state: { role: null }, assignments: [], scores: [] }) }
      else setError(e)
    }
  }, [token, judgeAccess])
  useEffect(() => {
    setData(null)
    setError(null)
    load()
    return () => { sequence.current++ }
  }, [load])
  return { data, error, load }
}

const roundClosed = state => state.rounds?.some(r => r.round === 'prelim' && r.status === 'closed')
const myScore = (data, projectId) => data.scores.find(s => s.project === projectId && s.round === 'prelim')

// Only the tasks actually assigned to this judge, in fixed booth order. Recused tasks
// stay out of the navigation: there is nothing to score there.
const scoringTasks = data => judging.sortBooth(data.assignments.filter(a => myScore(data, a.project)?.status !== 'recused'), data.state.judgeGroup)

export function JudgeTasks() {
  const { data, error, load } = useJudgeData()
  const [onlyPending, setOnlyPending] = useState(false)
  const [zone, setZone] = useState('')
  if (error) return <Page><Alert tone="danger" title="无法加载评审任务" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!data) return <Page><Loading /></Page>
  if (data.state.role !== 'judge') return <Page>当前账号没有评审权限。</Page>

  const myGroup = data.state.judgeGroup
  const all = judging.sortBooth(data.assignments, myGroup)
  // Zones come from the assigned booths only; 未安排 only appears when it exists.
  const zones = judging.boothZones(data.assignments)
  const unplaced = all.filter(a => !judging.boothOf(a)).length
  const zoned = zone === ''
    ? all
    : zone === '__none__'
      ? all.filter(a => !judging.boothOf(a))
      : all.filter(a => judging.boothZoneOf(a) === zone)
  const statusOf = a => myScore(data, a.project)?.status || 'missing'
  const pending = scoringTasks(data).filter(a => statusOf(a) !== 'submitted')
  const closed = roundClosed(data.state)
  const canContinue = pending.length > 0 && !closed
  const drafts = pending.filter(a => statusOf(a) === 'draft')
  const rows = onlyPending ? zoned.filter(a => pending.includes(a)) : zoned
  const taskLabel = a => judging.boothOf(a) || a.snapshot.name
  const scored = all.filter(a => statusOf(a) === 'submitted').length
  // Before booths are assigned every row would read 未安排, so the 展位 column waits until one exists.
  const booths = unplaced < all.length
  const tabs = [['', '全部', all.length], ...zones.map(z => [z, z, all.filter(a => judging.boothZoneOf(a) === z).length]), ...(unplaced ? [['__none__', '未安排展位', unplaced]] : [])]
  return (
    <Page>
      <div className="judge-tasks">
        <div className="judge-tasks__head">
          <div className="judge-tasks__title">
            <h1 className="ui-h2">初评任务</h1>
            <span className="badge badge--draft judge-tasks__group">{data.state.judgeGroup} 组</span>
          </div>
          <div className="judge-progress" role="group" aria-label="评审进度">
            <span className="judge-progress__label">已完成</span>
            <span className="judge-progress__value"><b className="num">{scored}</b><span className="num"> / {all.length}</span></span>
            <span className="judge-progress__sub"><span className="ov-bar" role="progressbar" aria-label="评审进度" aria-valuemin={0} aria-valuemax={all.length} aria-valuenow={scored}><span style={{ width: `${all.length ? Math.round(scored / all.length * 100) : 0}%` }} /></span><span className="num">已评 {scored} · 剩 {all.length - scored}</span></span>
          </div>
        </div>
        {(canContinue || drafts.length > 0) && (
          <div className="judge-tasks__bar">
            {canContinue && <Link className="btn btn--primary btn--sm judge-tasks__cta" to={'/judging/' + pending[0].project}>继续评分 · {taskLabel(pending[0])} →</Link>}
            {drafts.length > 0 && (
              <div className="judge-draft-strip" role="status">
                <span>{drafts.length} 件草稿未提交（{taskLabel(drafts[0])}）</span>
                <Link to={'/judging/' + drafts[0].project}>查看草稿</Link>
              </div>
            )}
          </div>
        )}
        {closed && <Alert tone="info" title="初评已锁定" />}
        <div className="card card--flush">
          {/* The same tabs as the admin lists, one per booth zone, in booth order. */}
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="按展位分区筛选">
              {tabs.map(([value, label, count]) => <button key={value || 'all'} type="button" role="tab" aria-selected={zone === value} onClick={() => setZone(value)}>{label}<em>{count}</em></button>)}
            </div>
            <label className="check"><input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} />只看未评（{pending.length}）</label>
          </div>
          {!all.length ? <>
            <Empty mark="0" title="还没有分配给你的作品" />
            {data.state.prelimSchedule?.length > 0 && (
              <div className="card-pad stack-sm">
                <div className="row wrap"><b>本组错峰巡展座位安排（共 {data.state.prelimSchedule.length} 支队伍）</b><span className="muted small">作品提交截止并开启初评后可直接在此打分</span></div>
                <div className="table-wrap">
                  <table className="table table--stack">
                    <thead><tr><th>场次</th><th>展位</th><th>团队</th><th>作品</th></tr></thead>
                    <tbody>
                      {data.state.prelimSchedule.map(item => (
                        <tr key={item.teamId}>
                          <td data-label="场次"><span className={`badge badge--${item.half === 1 ? 'admitted' : 'draft'}`}>{item.half === 1 ? '上半场' : '下半场'}</span></td>
                          <td data-label="展位">{item.booth ? <BoothBadge booth={item.booth} /> : '—'}</td>
                          <td data-label="团队"><b>{item.teamName}</b></td>
                          <td data-label="作品">{item.projectName || <span className="muted small">准备提交中</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </> : !rows.length ? <Empty mark="0" title="这个分区没有作品" /> : (
            <div className="table-wrap">
              {/* On a phone each task becomes a card (table--stack) with its status and button in view. */}
              <table className={`table judge-table table--stack${booths ? '' : ' judge-table--no-booth'}`}>
                <thead><tr>{booths && <th className="judge-table__booth">展位</th>}<th>作品</th><th>团队</th><th>我的评分</th><th>状态</th><th className="actions">操作</th></tr></thead>
                <tbody>
                  {rows.map(a => {
                    const s = myScore(data, a.project), status = s?.status || 'missing'
                    const view = judging.boothView(a), readOnly = ['submitted', 'recused'].includes(status)
                    const half = judging.halfForJudge(a, myGroup)
                    return (
                      <tr key={a.project}>
                        {booths && <td className="judge-table__booth" data-label="展位">{view ? <div className="stack-xs"><BoothBadge booth={view} large />{half ? <span className="muted small">{half === 1 ? '上半场' : '下半场'}</span> : null}</div> : <span className="muted small">未安排</span>}</td>}
                        <td className="person wrap"><b>{a.snapshot.name}</b><span className="clamp">{a.snapshot.summary || a.snapshot.punchline}</span></td>
                        <td data-label="团队">{a.snapshot.teamName}</td>
                        {/* A draft total is shown muted, so it never reads as a submitted score. */}
                        <td className="num" data-label="我的评分">{status === 'missing' || status === 'recused' ? '—' : status === 'draft' ? <span className="muted">{judging.total(s.scores)}<small> 草稿</small></span> : judging.total(s.scores)}</td>
                        <td data-label="状态"><span className={`badge badge--${judging.SCORE_TONE[status]}`}>{judging.SCORE_STATUS[status]}</span></td>
                        <td className="actions"><Link className={`btn btn--sm ${readOnly ? 'btn--quiet judge-table__view' : 'btn--ghost'}`} to={`/judging/${a.project}`}>{readOnly ? '查看' : '去评分'}</Link></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Page>
  )
}

export function JudgeProject() {
  const { projectId } = useParams()
  const { data, error, load } = useJudgeData()
  if (error) return <Page><Alert tone="danger" title="无法加载作品" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!data) return <Page><Loading /></Page>
  const a = data.assignments.find(x => x.project === projectId)
  if (data.state.role !== 'judge') return <Page>当前账号没有评审权限。</Page>
  if (!a) return <Page><Empty mark="—" title="这件作品没有分配给你"><Link to="/judging">返回任务列表</Link></Empty></Page>
  const order = scoringTasks(data)
  const at = order.findIndex(x => x.project === projectId)
  const s = myScore(data, projectId)
  // 提交并下一件 goes to the next task still to score (after this one, then from the top),
  // never to one already submitted; 上一件 / 下一件 just browse the booth order.
  const open = order.filter(x => x.project !== projectId && myScore(data, x.project)?.status !== 'submitted')
  const advance = open.find(x => order.indexOf(x) > at) || open[0] || null
  return (
    <ScoreSheet
      key={`${projectId}:${s?.version || 0}`}
      assignment={a} judgeGroup={data.state.judgeGroup} score={s} criteria={data.state.criteria} closed={roundClosed(data.state)} reload={load}
      prev={at > 0 ? order[at - 1] : null} next={at >= 0 && at < order.length - 1 ? order[at + 1] : null} advance={advance}
    />
  )
}

// A submitted, recused or locked sheet reads as text: each criterion's score out of its
// maximum and the comment, with no inputs or required marks left to suggest editing.
function ScoreReadout({ criteria, numbers, comment, status }) {
  return <>
    {/* Locked before it was submitted: the draft stays visible but says what it is. */}
    {status === 'draft' && <p className="muted small">草稿，未提交</p>}
    {['missing', 'recused'].includes(status) && <p className="muted small">未评分</p>}
    <dl className="score-readout">
      {criteria.map((c, i) => <div key={c.name}><dt>{c.name}</dt><dd className="num">{Number.isInteger(numbers[i]) ? numbers[i] : '—'}<small> / {c.max}</small></dd></div>)}
    </dl>
    {comment && <div className="score-readout__comment"><span className="field__label">评语</span><p className="prewrap">{comment}</p></div>}
  </>
}

// A link's text with break points after each slash, so a long URL wraps between path parts
// rather than inside a word.
const IMAGE = /\.(png|jpe?g|gif|webp)$/i

function JudgeCover({ file, onOpen }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let active = true
    let objectUrl
    flow.fileBlob(file._id, file.name).then(blob => {
      if (active) {
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      }
    }).catch(() => { /* Scoring remains available if the cover cannot load. */ })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [file._id, file.name])
  return url && <button type="button" className="judge-cover" onClick={() => onOpen(file)}><img src={url} alt="查看作品封面" /></button>
}

function UrlText({ url }) {
  return url.split(/(?<=\/)/).map((part, i) => <span key={i}>{part}<wbr /></span>)
}

const scoreGuide = [
  ['真机稳定跑通核心任务，异常可安全停止与恢复', [30,26,21,15]],
  ['直击真实痛点，交互巧妙且现场体验有亮点', [25,22,17,12]],
  ['端侧算力利用充分，软硬件协同与 48h 增量扎实', [20,17,13,9]],
  ['AI 实质加速代码与联调，真机验证链路完整', [15,13,10,6]],
  ['3 分钟演示清晰精准，文档与视频资料完整', [10,9,7,4]],
]
function ScoreSheet({ assignment, judgeGroup, score, criteria, closed, reload, prev, next, advance }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [section, setSection] = useState('score')
  const inputs = useRef([])
  const snap = assignment.snapshot
  const coverFile = snap.coverFileId && (snap.files || []).find(f => String(f._id) === String(snap.coverFileId) && IMAGE.test(f.name))
  const savedValues = score?.scores?.length === 5 ? score.scores.map(v => v == null ? '' : String(v)) : ['', '', '', '', '']
  const savedComment = score?.comment && score.status !== 'recused' ? score.comment : ''
  const [values, setValues] = useState(savedValues)
  const [comment, setComment] = useState(savedComment)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [tried, setTried] = useState(false)
  // Set right before a move that must not ask (submitting and advancing to the next task).
  const leaveApproved = useRef(false)
  // A submitted sheet can be revised by its judge while the round is open; 修改评分 flips this sheet
  // back into the form, and the round lock still wins.
  const [editing, setEditing] = useState(false)
  const revisable = !closed && score?.status === 'submitted'
  const locked = closed || score?.status === 'recused' || (revisable && !editing)
  // When this sheet was last revised, if ever. The server publishes the time but never the person.
  const revisedAt = score?.revisedAt || null
  const version = score?.version || 0
  const numbers = useMemo(() => values.map(v => (v === '' ? NaN : Number(v))), [values])
  const valid = judging.validScores(numbers)
  const sum = numbers.reduce((t, v) => t + (Number.isFinite(v) ? v : 0), 0)
  // The total adds up as the judge types; until all five are filled it says how many are in.
  const filled = numbers.filter(Number.isFinite).length
  const [preview, setPreview] = useState(null)
  const openImage = async f => {
    try { setPreview({ name: f.name, url: URL.createObjectURL(await flow.fileBlob(f._id, f.name)) }) } catch (e) { setError(e) }
  }
  const closeImage = () => { if (preview) URL.revokeObjectURL(preview.url); setPreview(null) }
  // Unsaved edits block direct navigation between tasks; submitting clears them.
  const dirty = !locked && (values.some((v, i) => v !== savedValues[i]) || comment !== savedComment)
  const [conflict, setConflict] = useState(false)

  async function act(name, fn, done, after) {
    setBusy(name); setError(null)
    try {
      await fn()
      toast(done)
      if (after) {
        // Advancing submit: navigate before any reload. Reloading here remounts this
        // sheet (the score.version key), unmounting the blocker mid-navigation and
        // discarding the queued advance. The destination page loads the next task;
        // the leave is pre-approved so the move never triggers a second confirm.
        leaveApproved.current = true
        setConfirm(null)
        after()
      } else {
        await reload()
        setConfirm(null)
      }
    } catch (e) {
      setError(e); setConfirm(null)
      // A conflict must never silently reload away unsaved edits; the judge chooses.
      if (e.code === 'VERSION_CONFLICT') {
        if (dirty) setConflict(true)
        else await reload()
      }
    } finally { setBusy(null) }
  }
  const save = submit => { setTried(true); if (!valid) return; if (submit) setConfirm('submit'); else act('save', () => judging.score(assignment.project, version, numbers, comment.trim(), false), '评分已暂存') }
  // Any move away with unsaved edits (links, 上一件 / 下一件, Back) asks in the page's own dialog.
  const leave = task => navigate(`/judging/${task.project}`)
  // 暂存并继续 from that dialog: save the draft without reloading (the next page loads its own data).
  const saveAndLeave = async () => {
    try { await judging.score(assignment.project, version, numbers, comment.trim(), false); toast('评分已暂存'); return true }
    catch (e) { setError(e); return false }
  }

  return (
    <Page>
      <LeaveGuard dirty={dirty} bypass={leaveApproved} onSave={saveAndLeave} saveDisabled={!valid} title="评分还没有提交" confirmLabel="暂存并继续" />
      <div className="page-head">
        <div>
          <div className="row wrap">
            <span className="ui-eyebrow"><Link to="/judging">初评任务</Link> · {snap.teamName}</span>
            <BoothBadge booth={judging.boothView(assignment)} />
            {judging.halfForJudge(assignment, judgeGroup) && <span className="badge badge--draft">{judging.halfForJudge(assignment, judgeGroup) === 1 ? '上半场' : '下半场'}</span>}
          </div>
          <h1 className="ui-h2">{snap.name}</h1>
        </div>
        <div className="row">
          {prev && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => leave(prev)}>← 上一件{judging.boothOf(prev) ? ` · ${judging.boothOf(prev)}` : ''}</button>}
          {next && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => leave(next)}>下一件{judging.boothOf(next) ? ` · ${judging.boothOf(next)}` : ''} →</button>}
          <span className={`badge badge--${judging.SCORE_TONE[score?.status || 'missing']}`}>{judging.SCORE_STATUS[score?.status || 'missing']}</span>
        </div>
      </div>
      {conflict && <Alert tone="warn" title="评分已在其他页面更新" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => { setConflict(false); reload() }}>载入最新内容</button>}>载入最新内容将替换未提交的修改。</Alert>}
      {error && <Alert tone="danger" title="操作没有完成">{error.code === 'VERSION_CONFLICT' && !conflict ? '评分刚在其他页面更新，已载入最新内容，请确认后再操作。' : errorMessage(error)}</Alert>}

      <div className="judge-segments" aria-label="作品视图">
        <button type="button" aria-pressed={section === 'score'} onClick={() => setSection('score')}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M11.5 2.5l2 2L5 13H3v-2l8.5-8.5z"/></svg>
          <span>现场打分</span>
        </button>
        <button type="button" aria-pressed={section === 'materials'} onClick={() => setSection('materials')}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/></svg>
          <span>作品资料与证据</span>
        </button>
      </div>
      <div className="judge-layout" data-section={section}>
        <div className="stack">
          <section className="card">
            {coverFile && <JudgeCover key={coverFile._id} file={coverFile} onOpen={openImage} />}
            {[snap.track, ...(snap.platforms || [])].filter(Boolean).length > 0 && (
              <div className="exhibit-platforms judge-platforms">{[snap.track, ...(snap.platforms || [])].filter(Boolean).map(tag => <span key={tag}>{tag}</span>)}</div>
            )}
            <p className="ui-lead">{snap.summary || snap.punchline}</p>
            <div className="judge-action-links">
              {[['video','观看演示视频'],['source','查看代码'],['demo','在线演示']].filter(([key]) => snap[key]).map(([key,label]) =>
                <a key={key} href={snap[key]} className={key === 'video' ? 'btn btn--primary' : 'btn btn--ghost'} target="_blank" rel="noopener noreferrer">
                  {key === 'video' && <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 1.8l7.5 4.2-7.5 4.2V1.8z"/></svg>}
                  <span>{label} ↗</span>
                </a>)}
            </div>
            {/* Only what the team filled in: an empty link or tag list takes no row. */}
            <dl className="detail summary judge-detail">
              {(snap.technologies || []).length > 0 && <div><dt>技术标签</dt><dd>{snap.technologies.join('、')}</dd></div>}
              {['source', 'demo', 'video'].filter(k => snap[k]).map(k => <div key={k}><dt>{LABELS[k]}</dt><dd><a href={snap[k]} target="_blank" rel="noreferrer noopener" className="link-break"><UrlText url={snap[k]} /></a></dd></div>)}
              {snap.description && <div className="judge-detail__wide"><dt>补充说明</dt><dd>{snap.description}</dd></div>}
            </dl>
          </section>
          <section className="card judge-evidence-card" aria-labelledby="judge-evidence-title">
            <h2 className="card__title" id="judge-evidence-title">开发证据</h2>
            <div className="judge-evidence-grid">
              {Object.entries({aiNativePlan:'AI Native · 15 分维度', onsiteWork:'48h 现场增量', rdkPlan:'端侧算力与硬件', priorWork:'入场前基础'}).map(([key,badge]) =>
                <div key={key}><small>{badge}</small><h3>{LABELS[key]}</h3><p>{snap.evidence?.[key] || '未填写'}</p></div>)}
            </div>
          </section>
          <BaselineCompare baseline={snap.registrationBaseline} evidence={snap.evidence} showId={false} />
          <ProjectReadme projectId={assignment.project} source={snap.source} round={assignment.round} />
          <section className="card card--flush" aria-label="附件">
            <h2 className="card__title">附件</h2>
            {!(snap.files || []).length ? <Empty mark="0">没有附件。</Empty> : (
              <ul className="inbox">
                {snap.files.map(f => (
                  <li key={f._id}><div><b className="break">{f.name}</b><span className="mono muted small">{formatSize(f.size)}</span></div>
                    <div className="row">
                      {IMAGE.test(f.name) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => openImage(f)}>预览</button>}
                      <button type="button" className="btn btn--quiet btn--sm" onClick={() => flow.downloadFile(f._id, f.name).catch(setError)}>下载</button>
                    </div></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {section === 'score' && <div className="judge-mobile-brief">
          <p>{snap.summary || snap.punchline}</p>
          {snap.video && <a href={snap.video} target="_blank" rel="noopener noreferrer" className="btn btn--primary btn--sm"><svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 1.8l7.5 4.2-7.5 4.2V1.8z"/></svg><span>演示视频 ↗</span></a>}
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSection('materials'); window.scrollTo({top:0, behavior:'smooth'}) }}>查看证据与 README →</button>
        </div>}
        <aside className="card stack judge-sheet" aria-labelledby="sheet-title">
          <div className="card__head"><h2 id="sheet-title" className="card__title">评分</h2>
            <span className="score-total num">{filled && score?.status !== 'recused' ? sum : '—'} <small>/ 100{!locked && filled > 0 && filled < criteria.length ? ` · 已填 ${filled} / ${criteria.length} 项` : ''}</small></span></div>
          {score?.reopenReason && <Alert tone="info" title="评分已重开，请重新提交">{score.reopenReason}</Alert>}
          {locked ? <>
            <ScoreReadout criteria={criteria} numbers={numbers} comment={savedComment} status={score?.status || 'missing'} />
            {revisedAt && <p className="muted small">已修改 · {formatFull(revisedAt)}</p>}
            {revisable && <div className="row judge-sheet__actions"><span className="toolbar__spacer" /><button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => setEditing(true)}>修改评分</button></div>}
          </> : <>
            {criteria.map((c, i) => (
              <div className="score-dimension" key={c.name}><Field hint={scoreGuide[i][0]} label={`${c.name}（0–${c.max}）`} required error={tried && !(Number.isInteger(numbers[i]) && numbers[i] >= 0 && numbers[i] <= c.max) ? `请填写 0–${c.max} 的整数` : undefined}>
                <input className="input num" type="number" inputMode="numeric" min={0} max={c.max} step={1} value={values[i]} disabled={!!busy}
                  ref={el => { inputs.current[i] = el }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); inputs.current[i + 1]?.focus() } }}
                  aria-label={`${c.name} 分数`}
                  onChange={e => setValues(v => v.map((x, j) => (j === i ? e.target.value : x)))} />
              </Field>
              <div className="score-presets">{scoreGuide[i][1].map((n,j) => <button type="button" key={n} aria-pressed={numbers[i] === n} disabled={!!busy} onClick={() => setValues(v => v.map((x,k) => k === i ? String(n) : x))}>{['满分','优秀','良好','一般'][j]} {n}</button>)}</div></div>
            ))}
            <Field label="评语（选填）" count={comment.length} max={2000}>
              <textarea className="textarea" value={comment} maxLength={2000} disabled={!!busy} onChange={e => setComment(e.target.value)} />
            </Field>
            <div className="row judge-sheet__actions judge-submit-bar">
              <div className="judge-mobile-total"><b>总分 {sum} / 100</b><small>已填 {filled}/5</small></div>
              <span className="toolbar__spacer" />
              <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => save(false)}>{busy === 'save' ? '保存中…' : '暂存'}</button>
              {advance
                ? <button type="button" className="btn btn--primary btn--sm" disabled={!!busy} onClick={() => save(true)}>{editing ? '保存修改' : '提交并下一件 →'}</button>
                : <button type="button" className="btn btn--primary btn--sm" disabled={!!busy} onClick={() => save(true)}>{editing ? '保存修改' : '提交评分'}</button>}
            </div>
          </>}
          {dirty && <p className="muted small">有未提交的修改</p>}
          {score?.updatedAt && <p className="muted small">最后更新 {formatFull(score.updatedAt)}</p>}
        </aside>
      </div>

      <ConfirmDialog open={confirm === 'submit'} title="提交评分？" confirmLabel={advance ? '提交并前往下一件' : '提交评分'} busy={busy === 'submit'}
        onConfirm={() => act('submit', () => judging.score(assignment.project, version, numbers, comment.trim(), true), '评分已提交', advance ? () => navigate(`/judging/${advance.project}`) : null)}
        onCancel={() => setConfirm(null)}>
        <p>总分 <b>{sum}</b>{advance && <> · 下一件 {advance.snapshot.name}{judging.boothOf(advance) ? `（${judging.boothOf(advance)}）` : ''}</>}</p>
      </ConfirmDialog>
      {preview && <Modal wide title={preview.name} onClose={closeImage}><img className="judge-image" src={preview.url} alt={preview.name} /></Modal>}
    </Page>
  )
}
