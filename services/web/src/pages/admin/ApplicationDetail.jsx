import { useReviewDraft } from '../../lib/use-review-draft'
import RejectionMode, { rejectionLabel, rejectionDone } from '../../components/RejectionMode'
import ApplicationText from '../../components/ApplicationText'
import UserId from '../../components/UserId'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useLocation, useParams } from 'react-router'
import { Page } from '../../components/Shell'
import { ActionButton, Alert, Badge, ConfirmDialog, Empty, Field, Loading, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { ACTION_LABELS, REVIEW_OPINIONS, recommendationSummary, workIdentityLabel, applicationLabel, consentKeys, hasRetiredConsents, privacyConsentLabel, STEPS, showsDetailField, LEGACY_LABELS, optionLabel } from '../../lib/application'
import * as ddc from '../../lib/ddc'
import { formatFull } from '../../lib/format'
import { useSession } from '../../session'
import { PAGE_SIZE } from './useApplications'
import { reviewFilters } from './reviewFilters'
import { can } from '../../lib/permissions'
import PrivateMessageDialog from '../../components/PrivateMessageDialog'

// Every decision notifies the applicant, so each one asks first.
export const DECISIONS = {
  waitlist: { label: '列入候补', done: '已列入候补', confirm: { title: '列入候补？' } },
  accepted: { label: '录取', done: '已录取，选手会收到站内通知', confirm: { title: '录取这份申请？' } },
  reopen: { label: '重新审核', done: '已回到待审核', confirm: { title: '重新审核这份申请？' } },
  rejected: { label: '不通过', done: '已标记为不通过，并通知选手', tone: 'danger', confirm: { title: '确认不通过？' } },
  restore: { label: '恢复原报名', done: '已恢复原报名和参赛状态', confirm: { title: '恢复原报名？' } },
  cancel: { label: '标记放弃参赛', done: '已标记为放弃参赛', tone: 'danger', confirm: { title: '标记为放弃参赛？' } },
}
export function AdmissionReminder() {
  return <Alert tone="warn">请先确认已与选手沟通。确认录取后，选手将收到站内通知。</Alert>
}
// Decisions offered on a pending application; reopen and cancel have their own buttons.
const PENDING_DECISIONS = ['accepted', 'waitlist', 'rejected']

// The form in the order applicants fill it; long answers take the full width.
const SECTIONS = [
  { title: '基本资料', fields: ['name', 'phone', 'email', 'org', 'link'] },
  { title: '技能与经历', fields: ['skills', 'team', 'attendance', 'experience', 'priorWork'] },
  { title: '开发计划', fields: ['idea', 'onsiteWork', 'rdkPlan', 'aiNativePlan', 'hardwareNeeds'] },
]
const LONG = new Set(['experience', 'priorWork', 'idea', 'onsiteWork', 'rdkPlan', 'aiNativePlan', 'hardwareNeeds', 'attendanceReason'])
const CONFLICTS = ['VERSION_CONFLICT', 'STATE_CONFLICT']

function OpinionActions({ current, busy, onPick, onWithdraw }) {
  return <div className="review-actions" role="group" aria-label="审核建议操作">
    {Object.entries(REVIEW_OPINIONS).map(([key,label]) => <button key={key} type="button" className={`btn btn--sm ${current && (current.decision || 'accepted') === key ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={!!current && (current.decision || 'accepted') === key} disabled={busy} onClick={() => onPick(key)}>{label}</button>)}
    <button type="button" className="btn btn--sm btn--ghost" disabled={busy || !current} onClick={onWithdraw}>撤回建议</button>
  </div>
}

export default function ApplicationDetail() {
  const { id } = useParams()
  // The list filters ride along in the query string so 返回 lands on the same page of results.
  const { search } = useLocation()
  const back = `/admin/applications${search}`
  const [app, setApp] = useState(null)
  const [error, setError] = useState(null)

  const seq = useRef(0)
  const load = useCallback(async () => {
    const n = ++seq.current
    try { const result = await ddc.applicationDetail(id); if (n === seq.current) { setApp(result); setError(null) } }
    catch (e) { if (n === seq.current) setError(e) }
  }, [id])
  useEffect(() => { setApp(null); setError(null); load(); return () => { seq.current++ } }, [load])

  if (error && !app) {
    if (error.status === 404 || error.status === 400) return <Page><Empty mark="—" title="找不到这份报名"><Link to={back}>返回报名列表</Link></Empty></Page>
    return <Page><Alert tone="danger" title="无法加载报名" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  }
  if (!app) return <Page><Loading /></Page>
  return <Review key={app.id} app={app} back={back} reload={load} />
}

function Review({ app, back, reload }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirming, setConfirming] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [note, setNote] = useState('')
  const [edits, setEdits] = useState({})
  const { templateLoading, templateError, reason, setReason, publicMessage, setPublicMessage, rejectionMode, setRejectionMode, resetDraft } = useReviewDraft()
  const [messaging, setMessaging] = useState(false)
  const [recommending, setRecommending] = useState(null)
  const [recommendationReason, setRecommendationReason] = useState('')
  const [readingPosition, setReadingPosition] = useState(null)
  const recommendationsRef = useRef(null)
  const publicMessageRequired = ['rejected', 'waitlist'].includes(confirming)
  const reasonRequired = ['waitlist', 'reopen', 'cancel', 'restore'].includes(confirming)
  const [nav, setNav] = useState(null)
  const [correcting, setCorrecting] = useState(null)
  const changedEdits = Object.entries(edits).filter(([id, text]) => text.trim() !== app.notes?.find(n => n.id === id)?.text)
  const dirty = !!note.trim() || changedEdits.length > 0
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const clearEdit = id => setEdits(prev => { const next = { ...prev }; delete next[id]; return next })
  const openDecision = decision => { setError(null); resetDraft(decision, app.details?.name); setConfirming(decision) }
  const returnParams = new URLSearchParams(back.split('?')[1])
  if (nav?.page > 1) returnParams.set('page', String(nav.page)); else if (nav) returnParams.delete('page')
  const returnPath = `/admin/applications${returnParams.size ? '?' + returnParams : ''}`
  const { me, access } = useSession()
  const jumpToRecommendations = () => {
    if (readingPosition !== null) {
      window.scrollTo({ top: readingPosition, behavior: 'auto' })
      setReadingPosition(null)
      return
    }
    setReadingPosition(window.scrollY)
    recommendationsRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
    recommendationsRef.current?.focus({ preventScroll: true })
  }

  // Writes return only status/stage/version, so reload to pick up the new history entry.
  async function act(fn, done) {
    setBusy(true); setError(null)
    try {
      await fn()
      toast(done)
      setConfirming(null); setDeleting(null)
      await reload()
      return true
    } catch (e) {
      setError(e)
      // The application changed elsewhere: show the latest so the next decision uses the new version.
      if (CONFLICTS.includes(e.code)) await reload()
      if (['GUARDIAN_CONFIRMATION_REQUIRED','AGE_GROUP_REQUIRED'].includes(e.code)) { setConfirming(null); await reload() }
      return false
    } finally {
      setBusy(false)
    }
  }

  const decide = decision => {
    const details = { reason: reason.trim(), publicMessage: publicMessage.trim(), ...(decision === 'rejected' ? { rejectionMode } : {}) }
    return act(() => decision === 'reopen' ? ddc.reopenReview(app.id, app.version, details)
      : decision === 'cancel' ? ddc.cancelParticipation(app.id, app.version, details)
      : decision === 'restore' ? ddc.restoreParticipation(app.id, app.version, details)
      : ddc.review(app.id, decision, app.version, details), decision === 'rejected' ? rejectionDone(rejectionMode) : DECISIONS[decision].done)
  }
  async function saveAndContinue() {
    setBusy(true); setError(null)
    try {
      for (const [id, text] of changedEdits) { await ddc.editNote(app.id, id, text.trim()); clearEdit(id) }
      if (note.trim()) { await ddc.addNote(app.id, note.trim()); setNote('') }
      blocker.proceed()
    } catch (e) { setError(e); await reload() }
    finally { setBusy(false) }
  }
  const addNote = async e => {
    e.preventDefault()
    if (note.trim() && await act(() => ddc.addNote(app.id, note.trim()), '备注已保存')) setNote('')
  }
  // Correcting the partner attribution is an audited admin action: old and new source,
  // operator and time land in the history; the application itself stays untouched.
  async function openCorrect() {
    setError(null)
    try { const list = await ddc.referrals(); setCorrecting({ options: list.items, selected: app.attribution?.partner?.code || '' }) }
    catch (e) { setError(e) }
  }
  const saveCorrection = () => act(() => ddc.correctReferral(app.id, correcting.selected || null, app.version), '来源已修正').then(ok => { if (ok) setCorrecting(null) })
  // History stores account ids; show the applicant as such and staff by name.
  const who = h => (h.actor === app.user ? '选手本人' : h.actorName || h.actor)
  const historyLabel = h => {
    if (h.action === 'accepted' && h.convertedToRecommendation) return '建议录取（历史补录）'
    if (h.decision && h.action.startsWith('recommendation')) return (h.action === 'recommendationWithdrawn' ? '撤回' : h.action === 'recommendationUpdated' ? '修改' : '提交') + REVIEW_OPINIONS[h.decision]
    return h.action === 'rejected' && h.rejectionMode === 'return' ? '退回补充资料' : ACTION_LABELS[h.action] || h.action
  }

  const d = app.details || {}
  const sections = d.schemaVersion === 2 ? [...STEPS.map(s => ({title:s.title,fields:s.fields.flatMap(k => k === 'privacyConsent' ? consentKeys(d) : showsDetailField(k, d) ? [k] : [])})), {title:'旧版报名内容',fields:Object.keys(LEGACY_LABELS).filter(k => d[k])}].filter(s => s.fields.length) : SECTIONS
  const pending = app.status === 'pending'
  const canRecommend = pending || app.status === 'rejected'
  const recommendations = app.recommendations || []
  const myRecommendation = recommendations.find(item => item.user === me?.id)
  const opinionSummary = recommendationSummary(recommendations)
  const openRecommendation = decision => {
    setError(null); setRecommendationReason(myRecommendation && (myRecommendation.decision || 'accepted') === decision ? myRecommendation.reason || '' : ''); setRecommending(decision)
  }
  const withdrawRecommendation = () => act(() => ddc.setRecommendation(app.id, false), '已撤回审核建议')
  const submitRecommendation = async () => {
    if (await act(() => ddc.setRecommendation(app.id, true, recommendationReason.trim(), recommending), '已记录审核建议')) setRecommending(null)
  }
  const value = k => {
    if (k === 'skills') return (d.skills || []).join('、')
    if (typeof d[k] === 'boolean') return d[k] ? '已确认' : '未确认'
    return optionLabel(k, d[k])
  }
  return (
    <Page wide>
      <div className="review" role="region" aria-label={d.name}>
        <div className="review-head">
          <div className="stack-sm">
            <Link className="ui-eyebrow back-link" to={returnPath} aria-label="返回报名列表"><span aria-hidden="true">‹</span>报名审核</Link>
            <h1 className="ui-h2">{d.name}</h1>
          </div>
          <div className="row review-head__actions">{access?.admin && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setMessaging(true)}>发私信</button>}<Neighbors id={app.id} version={app.version} onLoaded={setNav} /></div>
        </div>
        {error && <Alert tone="danger" title="操作没有完成">{CONFLICTS.includes(error.code) ? '这份报名刚被其他管理员或报名者更新，已载入最新状态，请确认后再操作。' : errorMessage(error)}</Alert>}

        {access?.admin && ['pending','accepted'].includes(app.status) && app.guardianAdmission?.blocked && <Alert tone="warn" title={app.guardianAdmission.status === 'ageMissing' ? '年龄段待补充' : '监护人确认'}
          action={app.guardianAdmission.required ? <Link className="btn btn--ghost btn--sm" to={`/admin/applications/guardians?q=${encodeURIComponent(app.user)}`}>去确认</Link> : undefined}>{app.guardianAdmission.reason}</Alert>}

        <div className="review-layout">
          <section className="card stack" aria-labelledby="detail-title">
            <h2 id="detail-title" className="card__title">报名内容</h2>
            <UserId value={app.user} />
            {!d.ageGroup && <p className="muted small">年龄段：未填写</p>}
            {access?.admin && ['18 岁以下','未满 14 岁','14—17 岁'].includes(d.ageGroup) && <Link className="text-link" to={`/admin/applications/guardians?q=${encodeURIComponent(app.user)}`}>查看监护人确认</Link>}
            <div className="row">
              <p className="muted small">{app.attribution?.partner ? `合作伙伴：${app.attribution.partner.name}（${app.attribution.partner.code}）` : '无合作伙伴来源'}{app.attribution?.conference && ' · 大会 H5'}</p>
              {access?.admin && app.status !== 'incomplete' && <button type="button" className="link-btn" disabled={busy} onClick={openCorrect}>修正来源</button>}
            </div>
            {d.privacyConsentAt && <p className="muted small">{privacyConsentLabel(d)}确认于 {formatFull(d.privacyConsentAt)}</p>}
            {d.confirmedAt && hasRetiredConsents(d) && <p className="muted small">原报名条款确认于 {formatFull(d.confirmedAt)}</p>}
            {sections.map(s => (
              <div key={s.title} className="stack-sm review-section">
                <h3 className="section-title">{s.title}</h3>
                <dl className="detail review-detail">
                  {s.fields.map(k => <div key={k} className={LONG.has(k) ? 'review-detail__wide' : undefined}><dt>{applicationLabel(k, d)}</dt><dd><ApplicationText>{value(k)}</ApplicationText></dd></div>)}
                </dl>
              </div>
            ))}
          </section>

          <aside className="review-sidebar">
            <section className="card stack-sm review-decision" aria-label="报名状态与操作">
              <div className="review-status"><p className="review-decision__name">{d.name}</p><div className="review-status__controls">{app.status !== 'incomplete' && <button type="button" className="review-shortcut" aria-controls="review-recommendations-panel" onClick={jumpToRecommendations}>{readingPosition !== null ? '返回阅读' : '审核建议'}</button>}<Badge rejectionMode={app.rejectionMode} roleTransfer={app.roleTransfer} status={app.status} stage={app.stage} /></div></div>
              {app.status === 'incomplete' && <p className="muted small">尚未提交</p>}
              {app.roleTransfer?.active && <div className="stack-sm"><p className="muted small">已转任{workIdentityLabel(app.roleTransfer.kind)}，原报名已保留。</p>
                {access?.admin && <ActionButton hideReason className="btn btn--ghost btn--sm" disabled={busy} reason={app.canRestoreParticipation ? '' : '请先撤销全部工作和评委权限'} onClick={() => openDecision('restore')}>恢复原报名</ActionButton>}
              </div>}
              {pending && access?.admin && (
                <div className="review-actions">
                  {PENDING_DECISIONS.map(key => [key, DECISIONS[key]]).map(([key, def]) => {
                    const current = (key === 'waitlist' && app.stage === 'waitlist')
                    const cls = key === 'accepted' ? 'btn--primary' : def.tone === 'danger' ? 'btn--danger' : 'btn--ghost'
                    return <ActionButton hideReason key={key} className={`btn btn--sm ${cls}`} disabled={busy} reason={key === 'accepted' && app.guardianAdmission?.blocked ? app.guardianAdmission.reason : current ? '已在候补中' : ''} onClick={() => openDecision(key)}>{def.label}</ActionButton>
                  })}
                </div>
              )}
              {!access?.admin && canRecommend && can(access, 'review') && <OpinionActions current={myRecommendation} busy={busy} onPick={openRecommendation} onWithdraw={withdrawRecommendation} />}
              {access?.admin && ['accepted', 'rejected', 'confirmed'].includes(app.status) && <div className="review-actions">
                {['accepted', 'rejected'].includes(app.status) && <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => openDecision('reopen')}>重新审核</button>}
                {access?.admin && ['accepted', 'confirmed'].includes(app.status) && <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => openDecision('cancel')}>标记放弃参赛</button>}
              </div>}
            </section>

            <div className="review-sidebar__scroll stack" tabIndex={0} role="region" aria-label="审核建议、备注和处理记录">
            {app.status !== 'incomplete' && <section id="review-recommendations-panel" ref={recommendationsRef} tabIndex={-1} className="card stack-sm" aria-labelledby="recommendations-title">
              <div className="review-recommendations__header"><h2 id="recommendations-title" className="card__title">审核建议</h2><span className="muted small">{recommendations.length} 人已给出建议</span></div>
              {opinionSummary.length > 0 && <div className="review-recommendations__summary muted small">{opinionSummary.map(label => <span key={label}>{label}</span>)}</div>}
              {recommendations.length ? <ul className="review-recommendations">
                {recommendations.map(item => <li key={item.user}><div className="review-recommendations__meta"><span><span>{item.name || item.user}</span>{item.user === me?.id && '（我）'}</span>{item.at && <time className="muted small" dateTime={item.at}>{formatFull(item.at)}</time>}</div><span className={`badge badge--${item.decision === 'rejected' ? 'rejected' : item.decision === 'waitlist' ? 'waitlist' : 'accepted'}`}>{REVIEW_OPINIONS[item.decision || 'accepted']}</span>{item.reason && <p className="review-recommendations__reason">{item.reason}</p>}</li>)}
              </ul> : <p className="muted small">暂无审核建议</p>}
              {canRecommend && access?.admin && <OpinionActions current={myRecommendation} busy={busy} onPick={openRecommendation} onWithdraw={withdrawRecommendation} />}
            </section>}
            <section className="card stack-sm" aria-labelledby="notes-title">
              <h2 id="notes-title" className="card__title">内部备注</h2>
              {app.notes?.length > 0 && (
                <div className="notes">
                  {app.notes.map(n => <NoteItem key={n.id} note={n} mine={app.status !== 'incomplete' && n.by === me?.id} busy={busy} onDelete={() => setDeleting(n)}
                    draft={edits[n.id]} onDraft={text => setEdits(prev => ({ ...prev, [n.id]: text }))} onCancel={() => clearEdit(n.id)}
                    onSave={async text => { if (await act(() => ddc.editNote(app.id, n.id, text), '备注已修改')) clearEdit(n.id) }} />)}
                </div>
              )}
              {app.status !== 'incomplete' && (
                <form className="note-form" onSubmit={addNote}>
                  <textarea className="textarea" disabled={busy} value={note} maxLength={1000} placeholder="添加备注" aria-label="添加备注" onChange={e => setNote(e.target.value)} />
                  <div className="row row--end"><span className="field__count">{note.length} / 1000</span><button type="submit" className="btn btn--ghost btn--sm" disabled={busy || !note.trim()}>保存备注</button></div>
                </form>
              )}
            </section>

            <section className="card stack-sm" aria-labelledby="history-title">
              <h2 id="history-title" className="card__title">处理记录</h2>
              <ol className="history history--stacked review-history">
                {(app.history || []).map((h, i) => <li key={i}><span><b>{historyLabel(h)}</b><span className="muted"> · {who(h)}</span></span><span className="mono muted">{formatFull(h.at)}</span>{h.reason && <p className="review-history__detail"><b>内部理由：</b>{h.reason}</p>}{h.publicMessage && <p className="review-history__detail"><b>通知说明：</b>{h.publicMessage}</p>}{(h.from || h.to) && <p className="review-history__detail"><b>来源修正：</b>{h.from ? `${h.from.name}（${h.from.code}）` : '无'} → {h.to ? `${h.to.name}（${h.to.code}）` : '清除'}</p>}</li>)}
              </ol>
              {/* Matches the id column of the CSV export and the server logs. */}
              <p className="muted small review-id">报名编号 <span className="mono">{app.id}</span></p>
            </section>
            </div>
          </aside>
        </div>
      </div>

      {messaging && <PrivateMessageDialog key={app.user} user={app.user} name={d.name} onClose={() => setMessaging(false)} />}
      <ConfirmDialog open={!!recommending} title={REVIEW_OPINIONS[recommending]} confirmLabel="提交建议" busy={busy} onConfirm={submitRecommendation} onCancel={() => setRecommending(null)}>
        <p>{d.name}</p>
        <Field label="建议理由（选填）" count={recommendationReason.length} max={1000}>
          <textarea className="textarea" aria-label="建议理由" rows={4} value={recommendationReason} maxLength={1000} disabled={busy} onChange={e => setRecommendationReason(e.target.value)} />
        </Field>
        {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      </ConfirmDialog>
      <ConfirmDialog open={!!confirming} title={DECISIONS[confirming]?.confirm.title} confirmLabel={confirming === 'rejected' ? rejectionLabel(rejectionMode) : DECISIONS[confirming]?.label} tone={DECISIONS[confirming]?.tone || 'primary'}
        busy={busy} confirmDisabled={(['accepted','rejected','waitlist'].includes(confirming) && (templateLoading || !!templateError)) || (confirming === 'accepted' && (templateLoading || !!templateError || !!app.guardianAdmission?.blocked)) || (confirming === 'rejected' && !rejectionMode) || (reasonRequired && !reason.trim()) || (publicMessageRequired && !publicMessage.trim())} onConfirm={() => decide(confirming)} onCancel={() => setConfirming(null)}>
        <p className="mono">{d.name} · {d.phone}</p>
        {confirming === 'accepted' && <AdmissionReminder />}
        {['accepted','rejected','waitlist'].includes(confirming) && templateLoading && <p>正在读取通知模板…</p>}
        {['accepted','rejected','waitlist'].includes(confirming) && templateError && <Alert tone="danger">通知模板加载失败，请关闭后重试。</Alert>}
        {confirming === 'rejected' && <RejectionMode value={rejectionMode} onChange={setRejectionMode} disabled={busy} />}
        {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
        {confirming !== 'rejected' && <label className="field">内部理由{reasonRequired ? '（必填）' : '（选填）'}
          <textarea className="textarea" aria-label="内部理由" required={reasonRequired} value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} disabled={busy} />
        </label>}
        <label className="field">给选手的通知说明{publicMessageRequired ? '（必填）' : '（选填）'}
          <textarea className="textarea" aria-label="给选手的通知说明" rows={6} required={publicMessageRequired} value={publicMessage} onChange={e => setPublicMessage(e.target.value)} maxLength={1000} disabled={busy} />
        </label>
      </ConfirmDialog>
      <ConfirmDialog open={blocker.state === 'blocked'} title="备注尚未保存" confirmLabel="保存并继续" cancelLabel="放弃修改" busy={busy}
        confirmDisabled={changedEdits.some(([, text]) => !text.trim())} onConfirm={saveAndContinue} onCancel={() => blocker.proceed()} onDismiss={() => blocker.reset()}>
        {changedEdits.some(([, text]) => !text.trim()) && <p>修改中的备注不能为空。</p>}
        {error && <Alert tone="danger" title="保存失败">{errorMessage(error)}</Alert>}
      </ConfirmDialog>
      <ConfirmDialog open={!!deleting} title="删除这条备注？" confirmLabel="删除" tone="danger" busy={busy}
        onConfirm={() => act(() => ddc.deleteNote(app.id, deleting.id), '备注已删除')} onCancel={() => setDeleting(null)}>
        <p className="note-quote">{deleting?.text}</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!correcting} title="修正邀请来源" confirmLabel="保存修正" busy={busy}
        confirmDisabled={!correcting || correcting.selected === (app.attribution?.partner?.code || '')}
        onConfirm={saveCorrection} onCancel={() => setCorrecting(null)}>
        <label className="field">合作伙伴来源
          <select className="select" value={correcting?.selected || ''} onChange={e => setCorrecting(c => c && { ...c, selected: e.target.value })}>
            <option value="">无（清除来源）</option>
            {correcting?.options.map(r => <option key={r.code} value={r.code} disabled={r.disabled && r.code !== app.attribution?.partner?.code}>{r.name}（{r.code}）{r.disabled ? ' · 已停用' : ''}</option>)}
          </select>
        </label>
        <p className="muted small">修正会记录操作人、时间与新旧来源；报名状态和其他报名内容不变。</p>
      </ConfirmDialog>
    </Page>
  )
}

// Authors can edit or delete their own notes in place.
function NoteItem({ note, mine, busy, onSave, onDelete, draft, onDraft, onCancel }) {
  if (draft !== undefined) {
    const save = async e => { e.preventDefault(); await onSave(draft.trim()) }
    return (
      <form className="note-item note-form" onSubmit={save}>
        <textarea className="textarea" value={draft} maxLength={1000} aria-label="修改备注" autoFocus disabled={busy} onChange={e => onDraft(e.target.value)} />
        <div className="row row--end">
          <span className="field__count">{draft.length} / 1000</span>
          <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={onCancel}>取消</button>
          <button type="submit" className="btn btn--ghost btn--sm" disabled={busy || !draft.trim() || draft.trim() === note.text}>保存</button>
        </div>
      </form>
    )
  }
  return (
    <div className="note-item">
      <header><b>{note.name || note.by}</b><span className="mono">{formatFull(note.at)}{note.editedAt && ' · 已编辑'}</span></header>
      {note.text}
      {mine && (
        <div className="note-item__actions">
          <button type="button" disabled={busy} onClick={() => onDraft(note.text)}>修改</button>
          <button type="button" className="danger" disabled={busy} onClick={onDelete}>删除</button>
        </div>
      )}
    </div>
  )
}

// The server anchors the queue by ID and recalculates page numbers after each decision.
function Neighbors({ id, version, onLoaded }) {
  const { search } = useLocation()
  const [nav, setNav] = useState(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    setNav(null); setError(false)
    const filters = reviewFilters(new URLSearchParams(search))
    ddc.applicationNeighbors(id, { ...filters, limit: PAGE_SIZE }).then(result => {
      if (live) { setNav(result); onLoaded(result) }
    }, () => { if (live) setError(true) })
    return () => { live = false }
  }, [id, version, search, onLoaded, retry])
  const link = row => {
    const params = new URLSearchParams(search)
    if (row.page > 1) params.set('page', String(row.page)); else params.delete('page')
    return `/admin/applications/${row.id}${params.size ? '?' + params : ''}`
  }
  if (error) return <button className="btn btn--ghost btn--sm" onClick={() => setRetry(n => n + 1)}>重新加载前后报名</button>
  if (!nav) return null
  return (
    <nav className="row review-nav" aria-label="切换报名">
      {nav.prev ? <Link className="btn btn--ghost btn--sm" to={link(nav.prev)}>‹ 上一份</Link> : <span className="btn btn--ghost btn--sm" aria-disabled="true">‹ 上一份</span>}
      <span className="muted small num">{nav.position ? `${nav.position} / ${nav.total}` : `当前申请已离开此列表 · 剩余 ${nav.total} 份`}</span>
      {nav.next ? <Link className="btn btn--primary btn--sm" to={link(nav.next)}>下一份 ›</Link> : <span className="btn btn--ghost btn--sm" aria-disabled="true">下一份 ›</span>}
    </nav>
  )
}
