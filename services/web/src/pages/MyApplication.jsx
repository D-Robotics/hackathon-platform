import ConfirmedGroupDialog, { ConfirmedGroupEntry } from '../components/ConfirmedGroup'
import '../styles/registration-head-actions.css'
import ReturnRequest from '../components/ReturnRequest'
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Page } from '../components/Shell'
import { Alert, Badge, ConfirmDialog, Empty, Loading, useToast } from '../components/ui'
import { JoinGroupDialog, JoinGroupInline } from '../components/JoinGroup'
import { PersonalCodeButton } from '../components/codes'
import Workspace from '../components/Workspace'
import FollowingColumns from '../components/FollowingColumns'
import Notifications from '../components/Notifications'
import RegistrationDetails from '../components/RegistrationDetails'
import { errorMessage } from '../lib/api'
import { canEditApplication, rejectionHistoryLabel, nextSteps, optionLabel, workIdentityLabel } from '../lib/application'
import * as ddc from '../lib/ddc'
import { formatDateTime, formatFull } from '../lib/format'
import { windowState } from '../lib/project'
import { useSession } from '../session'
import { conferenceReturnUrl, isConferenceEntry } from '../lib/conference-return'

const COPY = {
  draft: { title: '你还没有提交报名', lead: '填写报名表并提交后进入审核。草稿会自动保存，可以分几次完成。' },
  draftSaved: { title: '报名草稿已保存', lead: '继续填写并提交后进入审核。' },
  submitted: { title: '申请已提交，等待审核', lead: '组织方会逐份阅读报名表，结果会通过站内通知和邮件告诉你。审核开始前可以撤回修改。' },
  interview: { title: '报名正在审核中', lead: '审核过程中组织方可能会联系你沟通，请留意站内通知和电话。' },
  waitlist: { title: '你在候补名单中', lead: '有名额释放时会按顺序通知候补选手，请留意站内通知。' },
  accepted: { title: '恭喜，你已被录取。', lead: '请尽快确认参赛。确认后会开放组队和设备申请。' },
  softAccepted: { title: '你处于预录取状态', lead: '' },
  confirmed: { title: '你已确认参赛', lead: '现在可以组队并准备作品，活动当天到签到台核验身份后完成签到。' },
  checkedIn: { title: '已签到，欢迎来到现场', lead: '祝你在接下来的活动中玩得开心、做出好作品。' },
  rejected: { title: '报名审核未通过', lead: '修改报名资料后，重新提交审核。' },
  rejectedFinal: { title: '报名审核未通过', lead: '本次报名未通过，无法再次提交。' },
  returned: { title: '报名已退回，请补充资料', lead: '修改报名资料后，重新提交审核。' },
  cancelled: { title: '你已放弃参赛', lead: '感谢告知，名额会顺延给候补选手。' },
}

const ACTIONS = {
  withdraw: { title: '撤回申请？', body: '撤回后报名回到草稿状态，可以修改后重新提交。重新提交后会重新进入审核。', label: '撤回申请', tone: 'danger', done: '申请已撤回，可以继续修改' },
  confirm: { title: '确认参赛？', body: '确认后我们会为你预留名额，并开放组队和设备申请。', label: '确认参赛', tone: 'primary', done: '已确认参赛' },
  decline: { title: '放弃参赛资格？', body: '放弃后不能恢复，名额会顺延给候补选手。如已加入团队或申请了设备，请先退出或处理完毕。', label: '确认放弃', tone: 'danger', done: '已放弃参赛' },
}

export default function MyApplication() {
  const toast = useToast()
  const { refresh, refreshUnread, me, access } = useSession()
  const [view, setView] = useState(null)
  const [details, setDetails] = useState(false)
  const [workspace, setWorkspace] = useState(null)
  const [error, setError] = useState(null)
  const [pendingAction, setPendingAction] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [params, setParams] = useSearchParams()
  const [groupOpen, setGroupOpen] = useState(false)
  const [confirmedGroupOpen, setConfirmedGroupOpen] = useState(false)
  const [notificationRevision, setNotificationRevision] = useState(0)
  useEffect(() => {
    if (params.get('welcome') !== '1') return
    setGroupOpen(true)
    const next = new URLSearchParams(params)
    next.delete('welcome')
    setParams(next, { replace: true })
  }, [params, setParams])

  const load = useCallback(async () => {
    try { setView(await ddc.application()); setError(null) } catch (e) { setError(e) }
  }, [access?.status, access?.staff, access?.judge, access?.admin])
  useEffect(() => { load() }, [load])

  async function run() {
    const action = pendingAction
    setBusy(true); setActionError(null)
    try {
      setView(await ddc[action](view.version))
      toast(ACTIONS[action].done)
      setPendingAction(null)
      setNotificationRevision(n => n + 1)
      if (action === 'confirm') { setGroupOpen(false); setConfirmedGroupOpen(true) }
      refresh(); refreshUnread()
    } catch (e) {
      setActionError(e)
      // Someone (an organiser, another tab) changed the application: show the current state.
      if (['VERSION_CONFLICT', 'STATE_CONFLICT'].includes(e.code)) { setPendingAction(null); load() }
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Page><Alert tone="danger" title="无法加载报名信息" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!view) return <Page><Loading /></Page>

  const app = view.application
  const displayName = me?.name?.trim() || app.name || '选手'
  const key = app.status === 'draft' ? (view.registrationId ? 'draftSaved' : 'draft') : app.status === 'submitted' && app.stage ? app.stage : app.status
  const rejectionKey = app.status === 'rejected' ? !canEditApplication(app) ? 'rejectedFinal' : app.rejectionMode === 'return' ? 'returned' : null : null
  const copy = COPY[rejectionKey || key] || { title: '报名状态已更新', lead: '' }
  const confirmed = ['confirmed','checkedIn'].includes(app.status)

  if (view.readOnly) return <Page className="participant-ui registration-workspace">
    <div className="page-head"><div className="row wrap"><h1 className="ui-title">报名记录</h1>{view.roleTransfer?.active && <Badge status="cancelled" roleTransfer={view.roleTransfer} />}</div><Link className="btn btn--ghost btn--sm" to="/account">个人中心</Link></div>
    {view.registrationId ? <>
      <section className="card stack"><h2 className="ui-h3">{app.name || displayName}</h2>
        <p className="muted">{view.roleTransfer?.active ? `转任${workIdentityLabel(view.roleTransfer.kind)}后已退出参赛，原报名内容已保留。` : '原报名内容已保留。'}</p>
        <div><button type="button" className="btn btn--primary" onClick={() => setDetails(true)}>查看报名内容</button></div>
      </section>
      {details && <RegistrationDetails application={{ ...app, roleTransfer: view.roleTransfer }} registrationId={view.registrationId} onClose={() => setDetails(false)} />}
    </> : <Empty title="没有报名记录" />}
  </Page>

  return (
    <Page className="participant-ui registration-workspace">
      <div className="page-head">
        <div>
          <div className="row wrap">
            <h1 className="ui-title">{confirmed ? `你好，${displayName}` : '我的报名'}</h1>
            <Badge rejectionMode={app.rejectionMode} status={app.status} stage={app.stage} />
          </div>
          {confirmed && copy.lead && <p className="ui-lead">{copy.lead}</p>}
        </div>
        {view.registrationId && app.status !== 'draft' && <div className="registration-head-actions">
          <button className="btn" onClick={() => setDetails(true)}>查看报名内容 <span aria-hidden="true">↗</span></button>
          {isConferenceEntry() && (conferenceReturnUrl(me?.id) ? <a className="btn btn--primary" href={conferenceReturnUrl(me.id)}>返回大会报名 <span aria-hidden="true">↗</span></a> : <p>当前社区账号与大会报名账号不一致，请切换至原账号后返回大会报名。</p>)}
        </div>}
      </div>
      <FollowingColumns className="overview-grid">
        <div role="region" aria-label="参赛工作台内容">
          {actionError && !pendingAction && <Alert tone="danger" title="操作没有完成">{actionErrorText(actionError)}</Alert>}
          {['18 岁以下','未满 14 岁','14—17 岁'].includes(app.ageGroup) && <GuardianStatus />}
          {app.status === 'accepted' && (view.guardianAdmission?.blocked ? <Alert tone="warn" title={view.guardianAdmission.status === 'ageMissing' ? '年龄段待补充' : '监护人确认'}>{view.guardianAdmission.status === 'ageMissing' ? '报名缺少年龄段，请联系组织方核对。' : view.guardianAdmission.status === 'declined' ? '监护人未同意参赛，请联系组织方。' : '请联系组织方完成监护人确认后，再确认参赛。'}</Alert> : <Alert tone="warn" title="请尽快确认参赛">逾期未确认，名额可能顺延给候补选手。</Alert>)}
          {app.status === 'rejected' && <ReturnRequest request={view.returnRequest} canResubmit={canEditApplication(app)} />}
          <section className={confirmed ? "registration-actions" : "registration-status"}>
          {!confirmed && <><h2>{copy.title}</h2>{copy.lead && <p>{copy.lead}</p>}</>}
          <div className="status__cta">
            {confirmed && <Link className="btn" to="/resources">前往参赛资源 <span aria-hidden="true">→</span></Link>}
            {app.status === 'rejected' && canEditApplication(app) && <Link className="btn btn--primary btn--lg" to="/apply">修改资料 <i className="arrow">→</i></Link>}
            {app.status === 'draft' && <Link className="btn btn--primary btn--lg" to="/apply">{view.registrationId ? '继续填写' : '开始报名'} <i className="arrow">→</i></Link>}
            {app.status === 'submitted' && <button type="button" className="btn btn--danger" onClick={() => setPendingAction('withdraw')}>撤回申请</button>}
            {app.status === 'accepted' && <>
              <button type="button" className="btn btn--primary btn--lg" disabled={!!view.guardianAdmission?.blocked} onClick={() => setPendingAction('confirm')}>确认参赛 <i className="arrow">↗</i></button>
              <button type="button" className="btn btn--danger" onClick={() => setPendingAction('decline')}>无法参加</button>
            </>}
          </div>
          {!confirmed && <JoinGroupInline onOpen={() => setGroupOpen(true)} />}
          </section>
          {confirmed && <ConfirmedGroupEntry onOpen={() => setConfirmedGroupOpen(true)} />}
          {['accepted', 'confirmed', 'checkedIn'].includes(app.status) && <Workspace status={app.status} onState={setWorkspace} />}
          {view.registrationId && app.status !== 'draft' && <SubmittedRegistration app={app} />}
          <Notifications refreshKey={notificationRevision} onChange={refreshUnread} />
        </div>
        <div className="overview-side participation-flow" role="region" aria-label="报名进度与参赛信息">{confirmed && <section className="event-ticket"><span>example</span><b>活动安排</b><p>地点待公布</p><div className="event-ticket__person"><strong>{displayName}</strong><span>{workspace?.myTeam?.name || '尚未组队'}</span></div><PersonalCodeButton className="btn btn--ghost">查看个人码 ↗</PersonalCodeButton><button type="button" className="btn btn--ghost" onClick={() => setGroupOpen(true)}>话题群 ↗</button></section>}<Progress view={view} workspace={workspace} onDecline={() => setPendingAction('decline')} /></div>
      </FollowingColumns>
      {details && <RegistrationDetails application={app} registrationId={view.registrationId} onClose={() => setDetails(false)} />}
      {confirmed && <ConfirmedGroupDialog open={confirmedGroupOpen} onClose={() => setConfirmedGroupOpen(false)} />}
      <JoinGroupDialog open={groupOpen} onClose={() => setGroupOpen(false)} />
      <ConfirmDialog open={!!pendingAction} title={ACTIONS[pendingAction]?.title} confirmLabel={ACTIONS[pendingAction]?.label} tone={ACTIONS[pendingAction]?.tone}
        busy={busy} onConfirm={run} onCancel={() => setPendingAction(null)}>
        <p>{ACTIONS[pendingAction]?.body}</p>
        {actionError && <Alert tone="danger">{actionErrorText(actionError)}</Alert>}
      </ConfirmDialog>
    </Page>
  )
}

function GuardianStatus() {
  const [record,setRecord] = useState(null)
  useEffect(()=>{ let live=true; const load=()=>Promise.resolve().then(()=>ddc.guardian()).then(r=>{if(live)setRecord(r)}).catch(()=>{});load();const timer=setInterval(load,15000);return ()=>{live=false;clearInterval(timer)} },[])
  if(!record)return null
  const title=record.status==='confirmed'?'监护人已确认':record.status==='declined'?'监护人暂未同意':'待监护人确认'
  return <Alert tone={record.status==='confirmed'?'ok':'info'} title={title}>{record.status==='pending'?'工作人员会联系监护人确认参赛与信息使用。':record.status==='declined'?'请联系活动组织方了解后续安排。':'工作人员已记录确认结果。'}</Alert>
}

// The submitted application, restated from real data only (V12 registration summary).
// The registration ID stays in the progress card and the details drawer, so a card that
// holds nothing but that ID is dropped: no card without attendance, skills or a submit time.
function SubmittedRegistration({ app }) {
  const submitted = app.timeline?.find(h => h.action === 'submitted')
  if (!submitted && !app.attendance && !app.skills?.length) return null
  return (
    <section className="card" aria-labelledby="submitted-title">
      <div className="card-head">
        <h2 id="submitted-title" className="card__title">已提交的报名</h2>
        {submitted && <span className="small muted">{formatDateTime(submitted.at)} 提交</span>}
      </div>
      {!!(app.attendance || app.skills?.length) && <div className="registration-summary">
        {app.attendance && <div><span className="label">线下参与</span><b>{optionLabel('attendance', app.attendance)}</b></div>}
        {!!app.skills?.length && <div><span className="label">技能方向</span><b>{app.skills.join(' · ')}</b></div>}
      </div>}
    </section>
  )
}

function actionErrorText(e) {
  if (e.code === 'ACTIVE_OBLIGATIONS') return e.message + '。处理完毕后再放弃参赛。'
  if (e.code === 'VERSION_CONFLICT' || e.code === 'STATE_CONFLICT') return '报名状态刚刚发生了变化，已为你刷新，请确认后再操作。'
  return errorMessage(e)
}

// Right column: the recorded milestones and what is ahead, in the V12 flow layout.
function Progress({ view, workspace, onDecline }) {
  const app = view.application
  const done = app.timeline || []
  const ahead = nextSteps(app.status, app.stage, app.rejectionMode)
  const confirmed = ['confirmed','checkedIn'].includes(app.status)
  const team = workspace?.myTeam, project = workspace?.project
  const items = []
  for (const h of done) items.push({ kind: 'done', key: `d${h.action}${h.at}`, title: rejectionHistoryLabel(h), sub: formatFull(h.at), status: '已完成' })
  ahead.forEach((label, i) => {
    // 赛前培训只是日程展示，从未开始，也永远不标“进行中”或“已完成”。
    const training = label === '赛前培训'
    items.push({
      kind: i === 0 && !training ? 'active' : 'future', key: label, title: label,
      sub: i === 0 && !training && app.status === 'draft' ? '当前步骤' : label === '现场签到' ? '到场后通过顶部个人码核验' : undefined,
      status: label === '现场签到' ? '待签到' : i === 0 && !training ? '进行中' : '待开始',
    })
  })
  if (confirmed) {
    // Confirmed participants: the reference flow, filled with this account's real state.
    items.push({ kind: team ? 'done' : 'future', key: 'team', title: '团队组建', href: '/team', sub: team ? `${team.name} · ${team.count} / 4 人` : workspace ? '尚未组队' : '读取中…', status: team ? '已组队' : '待组队' })
    // No loan summary is loaded on this page, so the row stays an honest entry point.
    items.push({ kind: 'future', key: 'hardware', title: '硬件借还', href: '/devices?tab=records', sub: '查看申请、领取和归还', status: '查看借还' })
    items.push({ kind: project ? (project.ddcPublicationStatus === 'published' ? 'done' : 'active') : 'active', key: 'project', title: '作品提交', href: '/project', sub: project ? (project.ddcPublicationStatus === 'published' ? '作品已提交，可以继续更新' : '草稿已创建，继续完善开发证据') : workspace ? '尚未创建作品' : '读取中…', status: project?.ddcPublicationStatus === 'published' ? '已提交' : '待提交' })
    items.push({ kind: 'future', key: 'judging', title: '评审与结果', sub: '提交作品后等待评审安排', status: '待开始' })
  }
  // Only real, actionable next steps — never prototype placeholders, and nothing
  // while judging has locked the submission window.
  const win = windowState(workspace?.window)
  const todos = []
  if (confirmed && !team) todos.push({ to: '/team', label: '去组队' })
  if (confirmed && team && win.open && !project) todos.push({ to: '/project', label: '创建作品草稿' })
  if (project && win.open && project.ddcPublicationStatus !== 'published') todos.push({ to: '/project', label: '完善作品并提交' })

  return (
    <section className="card" aria-labelledby="progress-title">
      <div className="card-head">
        <h2 id="progress-title" className="card__title">报名进度</h2>
        {view.registrationId && <span className="mono muted small">REG-{view.registrationId.slice(-6).toUpperCase()}</span>}
      </div>
      <div className="flow-body">
        {!done.length && view.registrationId && app.status !== 'draft' && <div className="flow-current">
          <p className="row"><span className="muted">当前状态</span><Badge rejectionMode={app.rejectionMode} status={app.status} stage={app.stage} /></p>
        </div>}
        {items.length > 0 && <ol className="timeline">
          {items.map(item => <li key={item.key} className={item.kind}>
            <span className="dot" aria-hidden="true">{item.kind === 'done' ? '✓' : item.kind === 'active' ? '•' : ''}</span>
            <div className="grow">
              <div className="flow-row">
                {item.href ? <Link className="flow-title" to={item.href}>{item.title} <span aria-hidden="true">↗</span></Link> : <b className="flow-title">{item.title}</b>}
                <span className={`flow-status ${item.kind}`}>{item.status}</span>
              </div>
              {item.sub && <small>{item.sub}</small>}

            </div>
          </li>)}
        </ol>}
        {todos.length > 0 && <div className="flow-todo">
          <h3>当前待办</h3>
          {todos.map(t => <Link key={t.to + t.label} to={t.to}>{t.label} <span aria-hidden="true">→</span></Link>)}
        </div>}
        {app.status === 'confirmed' && <div className="quiet-line">
          <button type="button" className="btn btn--danger btn--sm" onClick={onDecline}>放弃参赛</button>
        </div>}
      </div>
    </section>
  )
}
