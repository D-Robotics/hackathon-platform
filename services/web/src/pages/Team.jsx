import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { TeamConversationDialog, TeamMessageInbox, useTeamInbox } from '../components/TeamConversations'
import { BoothBadge } from '../components/Booth'
import { Page } from '../components/Shell'
import { Alert, ConfirmDialog, Empty, Field, Loading, Modal, useAction } from '../components/ui'
import { errorMessage } from '../lib/api'
import { Pager, SearchBox } from './admin/useApplications'
import * as flow from '../lib/flow'
import { personName } from '../lib/format'
import { MAX_TEAM, windowState } from '../lib/project'
import '../styles/team-interactions.css'

const PAGE = 20
// 招募方向 and 分工 share the API's limits (team.create / team.edit).
export const RECRUITMENT_MAX = 300
export const ROLE_MAX = 100

// Participant team page: create or join a team, or manage the one you are in.
export default function Team() {
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState(null)
  // The inline edit form in the team card, toggled from the page head.
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState(() => params.get('chat') ? 'messages' : null)
  const [contactError, setContactError] = useState(null)
  const [contactBusy, setContactBusy] = useState(false)
  const inbox = useTeamInbox(!!state?.eligible)
  const chatId = params.get('chat')
  const openChat = id => setParams(previous => { const next = new URLSearchParams(previous);next.set('chat', id);return next })
  const closeChat = () => setParams(previous => { const next = new URLSearchParams(previous);next.delete('chat');return next }, { replace: true })
  const startConversation = async start => {
    if (contactBusy) return null
    setContactBusy(true);setContactError(null)
    try { const value = await start();openChat(value.conversation.id);return value }
    catch (error) { setContactError(error);return { error } }
    finally { setContactBusy(false) }
  }
  const contact = (target, applicantUser) => startConversation(() => flow.openTeamConversation(target._id, applicantUser))
  const contactMember = (target, memberUser) => startConversation(() => flow.openTeamMemberConversation(target._id, memberUser))
  const generation = useRef(0)
  const load = useCallback(async () => {
    const current = ++generation.current
    try {
      const next = await flow.state()
      if (current === generation.current) { setState(next); setLoadError(null) }
    } catch (e) { if (current === generation.current) setLoadError(e) }
  }, [])
  useEffect(() => {
    load()
    const refresh = () => { if (!document.hidden) load() }
    const timer = setInterval(refresh, 5000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); generation.current++ }
  }, [load])

  if (loadError && !state) return <Page className="participant-ui participant-team"><Alert tone="danger" title="无法加载团队信息" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(loadError)}</Alert></Page>
  if (!state) return <Page className="participant-ui participant-team"><Loading /></Page>
  const team = state.myTeam
  const permanentLocked = team?.permanentLocked === true
  const activeView = view === 'mine' && !team ? 'hall' : view || (team ? 'mine' : 'hall')
  return (
    <Page className="participant-ui participant-team">
      {loadError && <Alert tone="warn" title="团队信息暂未更新" action={<button type="button" className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(loadError)}</Alert>}
      <div className="page-head team-page-head">
        <div>
          <div className="row wrap">
            {/* The title is the real team name; the aria-label keeps the page role recognisable. */}
            <h1 className="ui-title" aria-label={team && activeView === 'mine' ? '我的团队' : undefined}>{activeView === 'mine' ? team.name : activeView === 'messages' ? '组队消息' : '组队大厅'}</h1>
            {team && activeView === 'mine' && <span className={`badge ${permanentLocked ? 'badge--confirmed' : team.complete ? 'badge--confirmed' : 'badge--pending'}`}>
              {team.count} / {state.maxTeamSize || MAX_TEAM} 人{permanentLocked ? ' · 已永久锁定' : team.complete ? ' · 已锁定' : ''}
            </span>}
            {/* The booth appears once here; member and project cards do not repeat it. */}
            {team && activeView === 'mine' && <BoothBadge booth={team.booth} />}
          </div>
          <p>{activeView === 'mine' ? team.recruitment || team.description || '还没有团队简介。' : activeView === 'messages' ? '和队长、队员或申请入队的选手聊聊。' : `每队 1–${state.maxTeamSize || MAX_TEAM} 人，找到合适的方向和队友。`}</p>
        </div>
        {!team && activeView === 'hall' && <button type="button" className="btn btn--primary team-create-entry" disabled={!state.eligible} aria-expanded={creating} aria-controls="team-create-form" onClick={() => setCreating(v => !v)}>{creating ? '收起创建' : '创建团队'}</button>}
        {activeView === 'mine' && team?.isOwner && !permanentLocked && !team.complete && <button type="button" className="btn" onClick={() => setEditing(true)}>编辑团队资料 <span aria-hidden="true">↗</span></button>}
      </div>
      <div className="team-view-tabs" role="tablist" aria-label="组队页面">
        {team && <button type="button" role="tab" aria-selected={activeView === 'mine'} onClick={() => setView('mine')}>我的团队</button>}
        <button type="button" role="tab" aria-selected={activeView === 'hall'} onClick={() => setView('hall')}>组队大厅</button>
        <button type="button" role="tab" aria-selected={activeView === 'messages'} disabled={!state.eligible} onClick={() => setView('messages')}>组队消息{inbox.data?.unread > 0 && <span className="team-message-count">{inbox.data.unread}</span>}</button>
      </div>
      {contactError && <Alert tone="danger">{errorMessage(contactError)}</Alert>}
      {!state.eligible && <Alert tone="info" title="确认参赛后才能组队" action={<Link className="btn btn--ghost btn--sm" to="/me">查看我的报名</Link>} />}
      {activeView === 'mine' && team && <MyTeam key={team._id} team={team} selfUser={state.user} project={state.project} files={state.files} window={state.window} onChange={load} editing={editing} setEditing={setEditing} permanentLocked={permanentLocked} onContact={contact} onContactMember={contactMember} contactBusy={contactBusy} />}
      {activeView === 'hall' && <NoTeam eligible={state.eligible} onChange={load} pendingTeams={state.pendingTeams || []} creating={creating} setCreating={setCreating} currentTeam={team} currentProject={state.project} onContact={contact} contactBusy={contactBusy} onShowMine={() => setView('mine')} />}
      {activeView === 'messages' && <TeamMessageInbox inbox={inbox} onOpen={openChat} />}
      {chatId && <TeamConversationDialog key={chatId} id={chatId} onClose={closeChat} onChanged={inbox.refresh} onContactCurrent={async teamId => { const result = await contact({ _id: teamId });if (result?.error) throw result.error }} />}
    </Page>
  )
}

function MyTeam({ team, selfUser, project, files, window: flowWindow, onChange, editing, setEditing, permanentLocked, onContact, onContactMember, contactBusy }) {
  const { busy, error, run } = useAction(onChange)
  // The form is always rebuilt from the team as it is right now, so a poll or a save
  // between visits never leaves stale names, recruitment or divisions behind.
  const blankForm = () => ({ name: team.name, description: team.description, recruitment: team.recruitment || '', roles: Object.fromEntries((team.members || []).map(m => [m.user, m.role || ''])) })
  const [form, setForm] = useState(blankForm)
  // While the form is closed it keeps tracking the latest polled team; once editing
  // starts the draft is frozen so a background poll cannot wipe what is being typed.
  useEffect(() => { if (!editing) setForm(blankForm()) }, [editing, team])
  const closeEdit = () => { setEditing(false); setForm(blankForm()) }
  const [confirm, setConfirm] = useState(null)
  const [transferTo, setTransferTo] = useState('')
  const [transferring, setTransferring] = useState(false)
  const captain = team.isOwner
  const others = (team.members || []).filter(m => m.user !== team.owner)
  const full = team.count >= MAX_TEAM
  const candidates = team.candidates || []
  const published = project?.ddcPublicationStatus === 'published'
  // 查看作品 when nothing can be edited any more: the team is locked, judging has
  // taken the submission window, or the window simply closed.
  const win = windowState(flowWindow)
  const judgingLocked = project?.ddcJudgingLocked === true
  const submissionOpen = win.open && !judgingLocked

  async function save(e) {
    e.preventDefault()
    // 分工 is sent for current members only; the API rejects anyone else.
    const memberRoles = (team.members || []).map(m => ({ user: m.user, role: (form.roles[m.user] || '').trim() })).filter(r => r.role)
    const ok = await run('edit', () => flow.editTeam(team._id, form.name.trim(), form.description.trim(), { recruitment: form.recruitment.trim(), memberRoles }), '团队信息已保存')
    if (ok) setEditing(false)
  }
  // The dialog closes either way; a failure shows in the team card.
  const confirmed = async () => {
    await run(confirm.kind, confirm.fn, confirm.done)
    setConfirm(null)
  }

  return (
    <div className="team-layout-v2">
      {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
      {permanentLocked
        ? <Alert tone="info" title="团队已永久锁定">作品已提交，团队资料和成员不能再调整。</Alert>
        : team.complete && <Alert tone="info" title="团队已锁定">暂时停止加入、退出和修改团队资料；队长可以解锁。</Alert>}

      {/* The edit form opens directly under the page head, next to what it edits. */}
      {editing && !permanentLocked && !team.complete && (
        <form className="card team-edit-form" onSubmit={save}>
          <div className="row between"><h3 className="card__title">编辑团队资料与招募方向</h3><button type="button" className="btn btn--ghost btn--sm" onClick={closeEdit}>收起</button></div>
          <div className="two">
            <Field label="队名" required count={form.name.length} max={50}>
              <input className="input" value={form.name} maxLength={50} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            </Field>
            <Field label="招募方向" count={form.recruitment.length} max={RECRUITMENT_MAX}>
              <input className="input" value={form.recruitment} maxLength={RECRUITMENT_MAX} placeholder="如：机械结构、ROS 2、前端交互" onChange={e => setForm(f => ({ ...f, recruitment: e.target.value }))} />
            </Field>
          </div>
          <Field label="团队简介" count={form.description.length} max={1000}>
            <textarea className="textarea" value={form.description} maxLength={1000} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          </Field>
          <fieldset className="field">
            <legend className="field__label">成员分工</legend>
            <div className="member-roles">
              {(team.members || []).map(m => (
                <Field key={m.user} label={personName(m.name) + (m.user === team.owner ? '（队长）' : '')} className="member-roles__item">
                  <input className="input" value={form.roles[m.user] || ''} maxLength={ROLE_MAX} placeholder="如：系统集成与推理部署"
                    aria-label={`${personName(m.name)} 的分工`} onChange={e => setForm(f => ({ ...f, roles: { ...f.roles, [m.user]: e.target.value } }))} />
                </Field>
              ))}
            </div>
          </fieldset>
          <div className="row row--end">
            <button type="button" className="btn btn--ghost btn--sm" onClick={closeEdit}>取消</button>
            <button type="submit" className="btn btn--primary btn--sm" disabled={!!busy || !form.name.trim()}>保存</button>
          </div>
        </form>
      )}

      {captain && candidates.length > 0 && (
        <section className="card card--flush team-candidates" aria-labelledby="candidates-title">
          <div className="notifications__head"><h2 id="candidates-title" className="card__title">入队申请</h2><span className="muted">{candidates.length} 条</span></div>
          <ul className="inbox">
            {candidates.map(c => (
              <li key={c.user}>
                <div>
                  <div className="row wrap">
                    <b>{personName(c.name)}</b>
                    {c.org && <span className="muted small">{c.org}</span>}
                    {(c.skills || []).map(s => <span key={s} className="skill-tag">{s}</span>)}
                  </div>
                  {c.message && <p className="prewrap">{c.message}</p>}
                  {c.switchFromTeamId && <span className="muted small">申请从「{c.switchFromTeamName || '原队伍'}」换队</span>}
                </div>
                <div className="team-candidate-actions">
                  <button type="button" className="btn btn--ghost btn--sm" disabled={contactBusy} onClick={() => onContact(team, c.user)}>沟通</button>
                  {!permanentLocked && <button type="button" className="btn btn--danger btn--sm" disabled={!!busy} onClick={() => run('reject:' + c.user, () => flow.rejectMember(team._id, c.user), '已拒绝申请')}>拒绝</button>}
                  {!permanentLocked && <button type="button" className="btn btn--primary btn--sm" disabled={!!busy || full || team.complete} onClick={() => run('accept:' + c.user, () => flow.acceptMember(team._id, c.user), `${personName(c.name)} 已加入团队`)}>接受</button>}
                </div>
              </li>
            ))}
          </ul>
          {!permanentLocked && full && <div className="notifications__body"><p className="muted small">团队已满员（{MAX_TEAM} 人）</p></div>}
        </section>
      )}

      <div>
        <div className="section-label">
          <h2>团队成员（{team.count} / {MAX_TEAM}）</h2>
          <span className="small muted">{captain && candidates.length ? `${candidates.length} 条待处理入队申请` : `队长 ${personName(team.ownerName)}`}</span>
        </div>
        <div className="member-grid">
          {(team.members || []).map(m => {
            const name = personName(m.name)
            // skills and role (分工) come from the registration data; anything missing
            // simply stays blank rather than being invented.
            const me = m.user === selfUser
            return (
              <article key={m.user} className={`card member-card${me ? ' is-me' : ''}`}>
                <div className="member-head">
                  <span className="member-avatar" aria-hidden="true">{name.slice(0, 1)}</span>
                  <div className="grow">
                    <h3>{name}{me && <span className="small muted">（你）</span>}</h3>
                    <div className="member-role">{m.user === team.owner ? '队长' : '队员'}{m.org ? ` · ${m.org}` : ''}</div>
                  </div>
                </div>
                {!!(m.skills || []).length && <div className="skill-tags">{m.skills.map(s => <span key={s} className="skill-tag">{s}</span>)}</div>}
                {(m.role || me) && <div className="member-foot"><span>{m.role ? `分工：${m.role}` : '当前登录账号'}</span></div>}
                {m.user === team.owner && !captain && <button type="button" className="btn btn--ghost btn--sm" disabled={contactBusy} onClick={() => onContact(team)}>联系队长</button>}
                {!me && m.user !== team.owner && <button type="button" className="btn btn--ghost btn--sm" disabled={contactBusy} onClick={() => captain ? onContact(team, m.user) : onContactMember(team, m.user)}>发消息</button>}
              </article>
            )
          })}
          {!team.complete && !permanentLocked && team.count < MAX_TEAM && (
            <article className="card member-card member-card--open" aria-label="空缺席位">
              <b>空缺席位（{MAX_TEAM - team.count} / {MAX_TEAM}）</b>
              {team.recruitment && <span className="small">寻觅：{team.recruitment}</span>}
              <span className="muted small">{captain ? '入队申请由你审核' : '新成员由队长审核加入'}</span>
            </article>
          )}
        </div>
      </div>

      <div className="team-side">
        <section className="card" aria-labelledby="team-project-title">
          <div className="row between"><h3 id="team-project-title">团队作品</h3>{project && <span className={`badge ${published ? 'badge--confirmed' : 'badge--pending'}`}>{published ? '已提交' : '草稿'}</span>}</div>
          <h2 className="team-project-name">{project?.name || '还没有作品草稿'}</h2>
          {project && <p className="small">{[project.track, files?.length ? `${files.length} 个附件` : ''].filter(Boolean).join(' · ')}</p>}
          <Link className={`btn ${captain && project && submissionOpen ? 'btn--primary' : 'btn--ghost'}`} to="/project">{captain && submissionOpen ? (project ? '继续编辑作品' : '创建作品') : '查看作品'} <span aria-hidden="true">↗</span></Link>
        </section>
        <section className="card" aria-labelledby="team-hardware-title">
          <h3 id="team-hardware-title">硬件使用</h3>

          <Link className="btn btn--ghost" to="/devices?tab=records">查看申请与借还 <span aria-hidden="true">↗</span></Link>
        </section>
      </div>

      <div className="team-controls">
        {captain && !permanentLocked && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => setConfirm({ kind: 'lock', title: team.complete ? '解锁团队？' : '锁定团队？', body: team.complete ? '解锁后，可以继续加入和退出团队、修改团队资料。作品提交后的永久锁定无法解除。' : '锁定后，暂时不能加入和退出团队，也不能修改团队资料。作品提交前，队长可以随时解锁。', label: team.complete ? '确认解锁' : '确认锁定', fn: () => flow.lockTeam(team._id, !team.complete), done: team.complete ? '团队已解锁' : '团队已锁定' })}>{team.complete ? '解锁团队' : '锁定团队'}</button>}
        {!captain && !team.complete && !permanentLocked && <button type="button" className="btn btn--danger btn--sm" onClick={() => setConfirm({ kind: 'leave', title: '退出团队？', body: '退出后需要重新申请才能回到这个团队。', label: '退出团队', fn: () => flow.leaveTeam(team._id), done: '已退出团队' })}>退出团队</button>}
        {captain && !others.length && !project && !team.complete && !permanentLocked && <button type="button" className="btn btn--danger btn--sm" onClick={() => setConfirm({ kind: 'leave', title: '解散团队？', body: '团队里只有你一个人，解散后团队会被删除。', label: '解散团队', fn: () => flow.leaveTeam(team._id), done: '团队已解散' })}>解散团队</button>}
        {captain && others.length > 0 && !team.complete && !permanentLocked && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => { setTransferTo(''); setTransferring(true) }}>移交队长</button>}
        {transferring && <Modal title="移交队长" busy={!!busy} onClose={() => setTransferring(false)} actions={<button type="button" className="btn btn--primary" disabled={!transferTo || !!busy} onClick={() => { setTransferring(false); setConfirm({ kind: 'transfer', title: '移交队长？', body: `移交后由 ${personName(others.find(m => m.user === transferTo)?.name)} 管理团队和提交作品，你会成为普通队员。`, label: '确认移交', fn: () => flow.transferCaptain(team._id, transferTo), done: '已移交队长' }) }}>下一步</button>}>
          <Field label="新队长">
            <select className="select" aria-label="移交给" value={transferTo} onChange={e => setTransferTo(e.target.value)}>
              <option value="">选择一位队员</option>
              {others.map(m => <option key={m.user} value={m.user}>{personName(m.name)}</option>)}
            </select>
          </Field>
        </Modal>}
      </div>

      <ConfirmDialog open={!!confirm} title={confirm?.title} confirmLabel={confirm?.label} tone={confirm?.kind === 'leave' ? 'danger' : 'primary'} busy={!!busy} onConfirm={confirmed} onCancel={() => setConfirm(null)}>
        <p>{confirm?.body}</p>
      </ConfirmDialog>
    </div>
  )
}

// 组队大厅: the list is the primary column; creating a team folds into a compact card.
// Search and the 仅看可加入 toggle reset the page, and my own pending applications stay
// pinned at the top with their withdraw button, even when they fall off the current page.
function NoTeam({ eligible, onChange, pendingTeams, creating, setCreating, currentTeam, currentProject, onContact, contactBusy, onShowMine }) {
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [openOnly, setOpenOnly] = useState(true)
  const [list, setList] = useState(null)
  const [listError, setListError] = useState(null)
  // A generation guard keeps an older request (slow network, stale filters) from
  // overwriting the response of a newer one; the effect cleanup invalidates on unmount.
  const generation = useRef(0)
  const loadList = useCallback(async () => {
    const current = ++generation.current
    try {
      const value = await flow.teams({ page, limit: PAGE, q, ...(openOnly ? { onlyOpen: 'true' } : {}) })
      if (current === generation.current) { setList(value); setListError(null) }
    } catch (e) { if (current === generation.current) setListError(e) }
  }, [page, q, openOnly])
  useEffect(() => {
    loadList()
    const resume = () => { if (!document.hidden) loadList() }
    const timer = setInterval(resume, 5000)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => { clearInterval(timer); window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume); generation.current++ }
  }, [loadList])
  // Filters jump back to the first page: a match on page 3 is nobody's page 2.
  useEffect(() => { setPage(1) }, [q, openOnly])
  const refresh = useCallback(async () => { await Promise.all([onChange(), loadList()]) }, [onChange, loadList])
  const { busy, error, run } = useAction(refresh)
  const refreshNow = async () => { setRefreshing(true); try { await refresh() } finally { setRefreshing(false) } }
  const [form, setForm] = useState({ name: '', description: '', recruitment: '' })
  const [refreshing, setRefreshing] = useState(false)
  const [applying, setApplying] = useState(null)
  const [details, setDetails] = useState(null)
  const [message, setMessage] = useState('')
  const [confirmSwitch, setConfirmSwitch] = useState(false)
  useEffect(() => setConfirmSwitch(false), [currentTeam?._id])

  async function create(e) {
    e.preventDefault()
    if (await run('create', () => flow.createTeam(form.name.trim(), form.description.trim(), form.recruitment.trim()), '团队已创建')) { setForm({ name: '', description: '', recruitment: '' }); setCreating(false) }
  }
  async function apply() {
    const send = () => currentTeam ? flow.applyToTeam(applying._id, message.trim(), { switchFromTeamId: currentTeam._id, confirmSwitch }) : flow.applyToTeam(applying._id, message.trim())
    if (await run('apply', send, '申请已发送，等待队长处理')) { setApplying(null); setMessage('');setConfirmSwitch(false) }
  }
  const withdraw = t => run('withdraw:' + t._id, () => flow.cancelApplication(t._id), '已撤回申请')
  const changeBlock = currentTeam?.permanentLocked ? '原团队已提交作品，不能换队。' : currentTeam?.complete ? '原团队已锁定，解锁后可以申请换队。' : currentTeam?.isOwner && currentTeam.count > 1 ? '换队前，请先在“我的团队”移交队长。' : currentTeam?.isOwner && currentProject ? '原团队已有作品，换队前请联系组织方处理。' : ''
  const joinable = t => eligible && !t.complete && !t.permanentLocked && t.count < MAX_TEAM && t._id !== currentTeam?._id && !changeBlock
  const openApplication = t => { setDetails(null); setApplying(t); setMessage('');setConfirmSwitch(false) }
  const contactTeam = t => { setDetails(null);setApplying(null);onContact(t) }
  const contactButton = t => eligible && !t.isOwner && <button type="button" className="btn btn--ghost btn--sm team-contact-button" aria-label={`联系 ${personName(t.ownerName)} 队长`} title="联系队长" disabled={contactBusy} onClick={() => contactTeam(t)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/></svg><span>联系队长</span></button>

  const pending = (pendingTeams || []).filter(t => t.applied)
  const pendingIds = new Set(pending.map(t => t._id))
  const rows = (list?.items || []).filter(t => !pendingIds.has(t._id))
  const detailTeam = details && (pending.find(t => t._id === details._id) || list?.items?.find(t => t._id === details._id) || details)
  return (
    <div className="team-hall">
      {changeBlock && <Alert tone="info">{changeBlock}</Alert>}
      {creating && <section className="card team-create team-create--inline" aria-labelledby="create-title">
<form id="team-create-form" className="stack" onSubmit={create}>
            <div className="row between">
              <h2 id="create-title" className="ui-h3">创建新团队</h2>
            </div>
            {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
            <Field label="队名" required count={form.name.length} max={50}>
              <input autoFocus className="input" value={form.name} maxLength={50} disabled={!eligible} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            </Field>
            <Field label="招募方向" count={form.recruitment.length} max={RECRUITMENT_MAX}>
              <input className="input" value={form.recruitment} maxLength={RECRUITMENT_MAX} placeholder="如：机械结构、ROS 2、前端交互" disabled={!eligible} onChange={e => setForm(f => ({ ...f, recruitment: e.target.value }))} />
            </Field>
            <Field label="团队简介" count={form.description.length} max={1000}>
              <textarea className="textarea" value={form.description} maxLength={1000} disabled={!eligible} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
            </Field>
            <div><button type="submit" className="btn btn--primary" disabled={!eligible || !form.name.trim() || !!busy}>{busy === 'create' ? '创建中…' : '创建团队'}</button></div>
          </form>
      </section>}

      {pending.length > 0 && <section className="card card--flush team-pending" aria-label="我发出的入队申请">
        <div className="notifications__head"><h2 className="card__title">我发出的入队申请</h2><span className="muted">{pending.length} 条待处理 · 置顶显示</span></div>
        <ul className="inbox">
          {pending.map(t => (
            <li key={t._id} className="team-list-row">
              <div className="team-list-copy">
                <div className="row team-list-title"><button type="button" className="team-list-name team-detail-trigger" title={t.name} aria-label={`查看队伍详情：${t.name}`} onClick={() => setDetails(t)}>{t.name}</button></div>
                <span className="muted small team-list-description">{t.count} / {MAX_TEAM} 人 · 队长 {personName(t.ownerName)}</span>
              </div>
              <div className="team-list-actions">{contactButton(t)}<button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => withdraw(t)}>撤回申请</button></div>
            </li>
          ))}
        </ul>
      </section>}

      <div className="hall-layout hall-layout--single">
        <section className="card card--flush" aria-labelledby="teams-title">
          <div className="notifications__head hall-head">
            <div className="row hall-title"><h2 id="teams-title" className="card__title">加入已有团队</h2><button type="button" className="btn btn--ghost btn--sm" disabled={refreshing || !!busy} onClick={refreshNow}>{refreshing ? '刷新中…' : '刷新队伍'}</button></div>
            <div className="row wrap">
              <SearchBox value={q} onChange={setQ} placeholder="搜索队名、方向或招募需求" />
              <label className="check hall-open-toggle"><input type="checkbox" checked={openOnly} onChange={e => setOpenOnly(e.target.checked)} /><span>仅看可加入</span></label>
            </div>
          </div>
          {error && !applying && <div className="notifications__body"><Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert></div>}
          {listError && <div className="notifications__body"><Alert tone="danger">{errorMessage(listError)}</Alert></div>}
          {!list && !listError && <Loading />}
          {list && !rows.length && <Empty mark="0">{q ? '没有符合条件的团队。' : openOnly ? '暂无可加入的团队。' : '暂无团队。'}</Empty>}
          {rows.length > 0 && (
            <ul className="inbox">
              {rows.map(t => (
                <li key={t._id} className="team-list-row">
                  <div className="team-list-copy">
                    <div className="row wrap team-list-title">
                      <button type="button" className="team-list-name team-detail-trigger" title={t.name} aria-label={`查看队伍详情：${t.name}`} onClick={() => setDetails(t)}>{t.name}</button>
                      <span className={`badge ${t.complete ? 'badge--confirmed' : 'badge--pending'}`}>{t.count} / {MAX_TEAM} 人</span>
                    </div>
                    <span className="muted small team-list-description">{[t.permanentLocked ? '已永久锁定' : t.complete ? '已锁定' : t.count >= MAX_TEAM ? '已满员' : '', t.recruitment ? `招募：${t.recruitment}` : '', t.description, `队长 ${personName(t.ownerName)}`].filter(Boolean).join(' · ')}</span>
                  </div>
                  <div className="team-list-actions">{t._id !== currentTeam?._id && contactButton(t)}{t._id === currentTeam?._id ? <button type="button" className="btn btn--quiet btn--sm" onClick={onShowMine}>我的团队</button> : t.applied
                    ? <button type="button" className="btn btn--quiet btn--sm" disabled={!!busy} onClick={() => withdraw(t)}>撤回申请</button>
                    : <button type="button" className="btn btn--ghost btn--sm" disabled={!joinable(t) || !!busy} onClick={() => openApplication(t)}>申请加入</button>}</div>
                </li>
              ))}
            </ul>
          )}
          {list && list.pagination.total > PAGE && <Pager pagination={{ ...list.pagination, page }} onPage={setPage} />}
        </section>

      </div>

      {detailTeam && <Modal title={detailTeam.name} className="team-detail-dialog" wide onClose={() => setDetails(null)} busy={!!busy}
        footer={<><button type="button" className="btn btn--ghost" disabled={!!busy} onClick={() => setDetails(null)}>关闭</button>{detailTeam._id !== currentTeam?._id && contactButton(detailTeam)}{detailTeam.applied
          ? <button type="button" className="btn btn--quiet" disabled={!!busy} onClick={async () => { if (await withdraw(detailTeam)) setDetails(null) }}>撤回申请</button>
          : joinable(detailTeam) && <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => openApplication(detailTeam)}>申请加入</button>}</>}>
        <div className="stack team-detail-content">
          <div className="row wrap"><span className="badge badge--draft">{detailTeam.count} / {MAX_TEAM} 人</span>{(detailTeam.permanentLocked || detailTeam.complete || detailTeam.count >= MAX_TEAM) && <span className="badge badge--draft">{detailTeam.permanentLocked ? '已永久锁定' : detailTeam.complete ? '已锁定' : '已满员'}</span>}</div>
          <p className="muted small">队长 {personName(detailTeam.ownerName)}</p>
          <section><h4>团队简介</h4><p className="prewrap">{detailTeam.description || '暂无团队简介'}</p></section>
          {detailTeam.recruitment && <section><h4>招募方向</h4><p className="prewrap">{detailTeam.recruitment}</p></section>}
        </div>
      </Modal>}

      <ConfirmDialog open={!!applying} title={`申请加入「${applying?.name}」`} confirmLabel="发送申请" busy={busy === 'apply'} confirmDisabled={!message.trim() || !!currentTeam && !confirmSwitch} onConfirm={apply} onCancel={() => setApplying(null)}>

        {error && applying && <Alert tone="danger">{errorMessage(error)}</Alert>}
        {applying && <div className="stack-sm team-apply-summary">
          <p className="muted small">{applying.count} / {MAX_TEAM} 人 · 队长 {personName(applying.ownerName)}</p>
          {applying.description && <p className="prewrap">{applying.description}</p>}
          {applying.recruitment && <p className="prewrap">招募方向：{applying.recruitment}</p>}
        </div>}
        <Field label="申请留言" required count={message.length} max={500}>
          <textarea className="textarea" value={message} maxLength={500} onChange={e => setMessage(e.target.value)} />
        </Field>
        {currentTeam && <label className="check team-switch-consent"><input type="checkbox" checked={confirmSwitch} onChange={e => setConfirmSwitch(e.target.checked)} /><span>队长通过后，退出「{currentTeam.name}」并加入「{applying?.name}」</span></label>}
      </ConfirmDialog>
    </div>
  )
}
