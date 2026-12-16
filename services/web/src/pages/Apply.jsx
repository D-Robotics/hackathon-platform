import { referralCandidates, clearReferral } from '../lib/referral-entry'
import { conferenceUidFor } from '../lib/conference-return'
import ReturnRequest from '../components/ReturnRequest'
import ConsentField from '../components/ConsentField'
import { useReferralClaim } from '../lib/use-referral-claim'
import '../styles/guardian-flow.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Page } from '../components/Shell'
import { JoinGroupCard, JoinGroupDialog } from '../components/JoinGroup'
import { Alert, Badge, Field, Loading, useToast } from '../components/ui'
import { ApiError, errorMessage, newIdempotencyKey } from '../lib/api'
import { canEditApplication, FIELD_BY_KEY, FORM_FIELDS, isVisible, LABELS, LIMITS, optionLabel, selectOptionFor, SKILLS, STEPS, TEAM_OPTIONS, draftErrors, formFrom, sameForm, stepOf, submitErrors } from '../lib/application'
import * as ddc from '../lib/ddc'
import { formatDateTime, formatTime } from '../lib/format'
import { useSession } from '../session'
import { SITE_HOME, PUBLIC_GUIDES_ENABLED } from '../lib/config'

export const AUTOSAVE_DELAY = 1200
const OFFLINE_RETRY = 10000

// 短文本输入（姓名、电话、邮箱、公司 / 学校、职位 / 专业、监护人电话）统一不拉满表单宽度。
const NARROW_FIELDS = new Set(['name', 'phone', 'email', 'org', 'position', 'guardianPhone'])

export default function Apply() {
  const { me } = useSession() ?? {}
  // Partner link attribution is automatic: the claim state lives with the application page.
  const referral = useReferralClaim(me?.id)
  const [view, setView] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [guardianState, setGuardianState] = useState(undefined)
  const reload = useCallback(async () => {
    try { setView(await ddc.application()); setLoadError(null) } catch (e) { setLoadError(e) }
  }, [])
  // Older under-14 applications may have their phone in the former guardian workflow.
  useEffect(() => { reload(); ddc.guardian().then(setGuardianState).catch(() => setGuardianState(null)) }, [reload])
  useEffect(() => {
    const w = view?.registrationWindow
    if (!w || w.open) return
    const until = Date.parse(w.start) - Date.parse(w.serverTime)
    const timer = setTimeout(reload, until > 0 ? Math.min(until + 100, 15000) : 15000)
    return () => clearTimeout(timer)
  }, [view, reload])

  if (loadError) return <Page><Alert tone="danger" title="无法加载报名表" action={<button className="btn btn--ghost btn--sm" onClick={reload}>重试</button>}>{errorMessage(loadError)}</Alert></Page>
  if (!view) return <Page><Loading /></Page>
  if (view.application.status === 'draft' && view.registrationWindow?.open === false) {
    const w = view.registrationWindow
    const ended = w.end && Date.parse(w.serverTime) > Date.parse(w.end)
    return <Page className="participant-ui"><div className="stack"><h1 className="ui-title">{ended ? '报名已截止' : '报名尚未开放'}</h1><p className="ui-lead">报名时间：{formatDateTime(w.start)} 至 {formatDateTime(w.end)}（北京时间）</p><div><a className="btn btn--primary" href={SITE_HOME}>返回活动首页</a></div></div></Page>
  }
  if (view.application.status === 'rejected' && !canEditApplication(view.application)) return <Page className="participant-ui"><div className="stack"><Badge status="rejected" /><h1 className="ui-title">报名审核未通过</h1><ReturnRequest request={view.returnRequest} canResubmit={false} /><p className="ui-lead">本次报名未通过，无法再次提交。</p><div><Link className="btn btn--primary" to="/me">查看我的报名</Link></div></div></Page>
  if (!canEditApplication(view.application)) {
    return (
      <Page className="participant-ui">
        <div className="stack">
          <Badge status={view.application.status} stage={view.application.stage} />
          <h1 className="ui-title">你的申请已提交</h1>
          <p className="ui-lead">提交后报名表不能再修改。待审核期间可以在“我的报名”撤回后重新编辑。</p>
          <div><Link className="btn btn--primary" to="/me">查看我的报名</Link></div>
        </div>
      </Page>
    )
  }
  if (guardianState === undefined) return <Page><Loading /></Page>
  const recordedAge = view.application.ageGroup
  const recordedChoice = selectOptionFor('ageGroup', recordedAge)
  const legacyGuardian = guardianState?.ageGroup === '未满 14 岁'
  const guardianNewer = legacyGuardian && (!view.updatedAt || Date.parse(guardianState.updatedAt) > Date.parse(view.updatedAt))
  const fromGuardian = guardianNewer && recordedChoice !== '18 岁以下'
  const age = (fromGuardian ? '18 岁以下' : recordedChoice) || (legacyGuardian ? '18 岁以下' : '')
  // An untouched older draft retains its original stored age value.
  const ageValue = !fromGuardian && recordedChoice === age && recordedAge ? recordedAge : age
  const initial = { ...view, application: { ...view.application, ageGroup: ageValue,
    ...(age === '18 岁以下' ? { guardianPhone: view.application.guardianPhone || guardianState?.phone || '' } : {}) } }
  return <ApplyForm key={`${view.version}-${age}`} initial={initial} savedApplication={view.application} onReload={reload} referral={referral} />
}

// Saves the form as a draft shortly after each change. Saves run one at a time
// with the version from the previous response; a failed save is retried with the
// same Idempotency-Key as long as the content has not changed since.
function useAutosave(initial, form, savedApplication) {
  const version = useRef(initial.version)
  const saved = useRef(formFrom(savedApplication || initial.application))
  const formRef = useRef(form)
  formRef.current = form
  const pending = useRef(null)
  const chain = useRef(Promise.resolve())
  const retryTimer = useRef()
  const [state, setState] = useState({ status: 'idle', savedAt: null, error: null })

  const flushOnce = useCallback(async override => {
    for (;;) {
      const snapshot = override ?? formRef.current
      override = undefined
      if (sameForm(snapshot, saved.current)) return
      if (Object.keys(draftErrors(snapshot)).length) { setState(s => ({ ...s, status: 'invalid' })); return }
      const signature = JSON.stringify([snapshot, version.current])
      if (pending.current?.signature !== signature) pending.current = { signature, key: newIdempotencyKey() }
      setState(s => ({ ...s, status: 'saving', error: null }))
      const r = await ddc.saveDraft(snapshot, version.current, pending.current.key)
      pending.current = null
      version.current = r.version
      saved.current = snapshot
      setState({ status: 'saved', savedAt: new Date(), error: null })
    }
  }, [])

  // Resolves once the current form is on the server; rejects with the ApiError otherwise.
  // An override snapshot covers changes whose state update has not rendered yet (a
  // pending custom skill committed right before moving on) so they are not lost.
  const flush = useCallback(override => {
    clearTimeout(retryTimer.current)
    const run = chain.current.then(() => flushOnce(override))
    chain.current = run.catch(() => {})
    return run.catch(error => {
      if (error.code === 'IDEMPOTENCY_CONFLICT') pending.current = null
      const status = ['VERSION_CONFLICT','FORM_VERSION_CHANGED'].includes(error.code) ? 'conflict' : error.code === 'STATE_CONFLICT' ? 'closed' : 'error'
      setState(s => ({ ...s, status, error }))
      const wait = error.code === 'RATE_LIMITED' ? (error.retryAfter || 60) * 1000 : (error.status === 0 || error.status >= 500) ? OFFLINE_RETRY : null
      if (wait) retryTimer.current = setTimeout(() => flush().catch(() => {}), wait)
      throw error
    })
  }, [flushOnce])

  const dirty = !sameForm(form, saved.current)
  useEffect(() => {
    if (!dirty || state.status === 'conflict' || state.status === 'closed') return
    const t = setTimeout(() => flush().catch(() => {}), AUTOSAVE_DELAY)
    return () => clearTimeout(t)
  }, [form, dirty, flush, state.status])

  // Keep local edits after a conflict: adopt the server's version and save over it.
  const overwrite = useCallback(async latestVersion => {
    version.current = latestVersion
    pending.current = null
    setState(s => ({ ...s, status: 'idle', error: null }))
    return flush()
  }, [flush])

  useEffect(() => () => clearTimeout(retryTimer.current), [])
  return { state, dirty, flush, overwrite, version }
}

function ApplyForm({ initial, savedApplication, onReload, referral }) {
  const navigate = useNavigate()
  const toast = useToast()
  const { refresh, refreshUnread, me } = useSession()
  const [form, setForm] = useState(() => formFrom(initial.application))
  const [step, setStep] = useState(0)
  const [showErrors, setShowErrors] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [customSkill, setCustomSkill] = useState('')
  const heading = useRef(null)
  const { state, dirty, flush, overwrite, version } = useAutosave(initial, form, savedApplication)

  const errors = showErrors ? submitErrors(form) : draftErrors(form)
  // Step completion comes from the real submit rules, so the indicator can only be
  // right: one count per step, of the fields submit() would still refuse.
  const required = submitErrors(form)
  const missingByStep = STEPS.map(s => s.fields.filter(f => required[f]).length)
  const set = (key, value) => setForm(f => ({ ...f, [key]: value }))

  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Move the focus to the field that blocks the step, after the step has rendered.
  const focusField = key => {
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-field="${key}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'center' })
      el.focus({ preventScroll: true })
    })
  }
  const go = (n, field) => {
    setStep(n)
    window.scrollTo?.(0, 0)
    requestAnimationFrame(() => {
      if (field) focusField(field); else heading.current?.focus({ preventScroll: true })
    })
  }

  async function next() {
    // The committed skill is passed along: state updates have not rendered yet, so the
    // flush must save the form addSkill produced, not the stale rendered one.
    try { await flush(addSkill()) } catch { /* the save indicator explains it; moving on is still fine */ }
    go(step + 1)
  }

  async function resolveConflict(keepMine) {
    if (!keepMine) { onReload(); return }
    try {
      const latest = await ddc.application()
      if (!canEditApplication(latest.application)) { onReload(); return }
      await overwrite(latest.version)
      toast('已用你的内容覆盖草稿')
    } catch (e) { setSubmitError(e) }
  }

  async function submit() {
    setShowErrors(true)
    setSubmitError(null)
    // A pending custom skill counts as typed content: commit it before validating.
    const current = addSkill()
    const found = submitErrors(current)
    const first = Object.keys(found)[0]
    if (first) {
      if (stepOf(first) !== step) go(stepOf(first), first)
      else focusField(first)
      return
    }
    setSubmitting(true)
    try {
      await flush(current)
      // 在途认领结束后再读取候选；无效来源不拦普通报名，settle 从不拒绝。
      await referral.settle()
      await ddc.submit(current, version.current, { referralCandidates: referral.locked ? [] : referralCandidates(me?.id), conferenceUid: conferenceUidFor(me?.id) })
      clearReferral()
      toast('申请已提交')
      await Promise.all([refresh(), refreshUnread()])
      navigate('/me?welcome=1', { replace: true })
    } catch (e) {
      setSubmitError(e)
      setSubmitting(false)
    }
  }
  const current = STEPS[step]
  // 报名表所有字段统一为「标题 → 说明 → 输入 / 选择」；错误提示与字数仍在输入之后。
  const fieldNode = f => {
    const fieldClass = [f.key === 'experience' ? 'field--hint-strong' : '', NARROW_FIELDS.has(f.key) ? 'apply__narrow' : ''].filter(Boolean).join(' ') || undefined
    if (f.type === 'multi') return <fieldset key={f.key} className={`field ${errors.skills ? 'field--invalid' : ''}`}>
      <legend className="field__label"><span>{f.label}</span><span className="req">*</span></legend>
      {f.description && <p className="field__hint">{f.description}</p>}
      <div className="choices">{[...new Set([...f.options, ...form.skills])].map(skill => <label className="choice" key={skill}><input type="checkbox" checked={form.skills.includes(skill)} onChange={e => set('skills',e.target.checked ? [...form.skills,skill] : form.skills.filter(s => s !== skill))} /><span>{skill}</span></label>)}</div>
      <div className="inline-add"><input className="input" value={customSkill} maxLength={80} placeholder="其他技能，回车添加" aria-label="添加其他技能" data-field="skills" onChange={e => setCustomSkill(e.target.value)} onKeyDown={e => { if(e.key === 'Enter' && !e.nativeEvent.isComposing) {e.preventDefault();addSkill()} }} /><button type="button" className="btn btn--ghost btn--sm" onClick={addSkill} disabled={!customSkill.trim()}>添加</button></div>
      {errors.skills && <span className="field__error">{errors.skills}</span>}
    </fieldset>
    if (f.type === 'consent') return <ConsentField key={f.key} field={f} checked={form[f.key]} onChange={value => set(f.key,value)} error={errors[f.key]} />
    if (f.type === 'select') return <RadioField key={f.key} field={f} value={form[f.key]} error={errors[f.key]} onChange={value => set(f.key, value)} />
    if (f.key === 'hardwareNeeds') return (
      <Field key={f.key} label={f.label} required={f.required} error={errors[f.key]} count={form[f.key].length} max={LIMITS[f.key]}>
        <div className="field__hint apply__hardware-ref">
          <p>{f.description}</p>
          <p>现场硬件参考：开发板、人形机器人、机器狗、机械臂与灵巧手、移动机器人、相机与视觉、电机与舵机、3D 打印与打样、交互与开发工具。</p>
        </div>
        <textarea className="textarea" name={f.key} data-field={f.key} value={form[f.key]} maxLength={LIMITS[f.key]} placeholder={f.placeholder} onChange={e => set(f.key, e.target.value)} />
      </Field>
    )
    const props={key:f.key,label:f.label,name:f.key,required:f.required,form,set,errors,hint:f.description,fieldClass}
    if(['name','phone','guardianPhone','email','org','position','city','departureCity','travelCost'].includes(f.key)) return <TextInput {...props} type={f.key==='email'?'email':['phone','guardianPhone'].includes(f.key)?'tel':f.key==='travelCost'?'number':'text'} min={f.key==='travelCost'?0:undefined} step={f.key==='travelCost'?1:undefined} />
    return <TextArea {...props} placeholder={f.placeholder} />
  }
  return (
    <Page className="participant-ui application-editor">
      <div className="apply">
        <aside className="apply-navigation" aria-label="报名填写进度"><EventCard />
          <ol className="steps" style={{ '--n': STEPS.length }}>
            {STEPS.map((s, i) => {
              const missing = missingByStep[i]
              const status = i === step
                ? <span className="steps__state is-current">填写中</span>
                : missing
                  ? <span className="steps__state is-warn">{`待补 ${missing} 项`}</span>
                  : <span className="steps__state is-done">已完成</span>
              return (
                <li key={s.title} className={`${i < step ? 'is-done' : ''} ${i === step ? 'is-current' : ''} ${missing && i !== step ? 'has-missing' : ''}`}>
                  <button type="button" className="steps__link" onClick={() => go(i)} aria-current={i === step ? 'step' : undefined}>
                    <span>{s.title}</span>{status}
                  </button>
                </li>
              )
            })}
          </ol>
          <JoinGroupCard compact />
        </aside>
        <div className="apply__form" role="region" aria-label="报名资料表单">
          {initial.application.status === 'rejected' && <ReturnRequest request={initial.returnRequest} />}
          <div>

            <h1 className="ui-title apply__title" tabIndex={-1} ref={heading}>{current.heading}</h1>
            {current.lead && <p className="ui-lead apply__lead">{current.lead}</p>}
          </div>
          <button type="button" className="apply__group" onClick={() => setGroupOpen(true)}>
            <span className="apply__group__text"><b>黑客松话题群</b><small>{PUBLIC_GUIDES_ENABLED ? '选手手册、赛程提醒和技术答疑' : '赛程提醒和技术答疑'}</small></span>
            <span className="apply__group__cta">查看二维码 ↗</span>
          </button>


          {state.status === 'conflict' && (
            <Alert tone="warn" title="报名表已在其他页面更新" action={<>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => resolveConflict(false)}>载入最新内容</button>
              <button type="button" className="btn btn--quiet btn--sm" onClick={() => resolveConflict(true)}>保留我的修改并覆盖</button>
            </>}>自动保存已暂停。</Alert>
          )}
          {state.status === 'closed' && (
            <Alert tone="info" title="这份报名已在其他页面提交" action={<Link className="btn btn--ghost btn--sm" to="/me">查看我的报名</Link>}>提交后报名表不能再修改。</Alert>
          )}

          {step === STEPS.length - 1 && <dl className="detail summary">
            {FORM_FIELDS.filter(f => f.type !== 'consent' && isVisible(f,form)).map(f => <div key={f.key} className={errors[f.key] ? 'summary--invalid' : ''}>
              <dt><span>{f.label}</span>{errors[f.key] && <button type="button" className="link-btn" onClick={() => go(stepOf(f.key))}>去填写</button>}</dt>
              <dd>{Array.isArray(form[f.key]) ? form[f.key].join('、') : optionLabel(f.key, String(form[f.key] ?? '')) || '未填写'}</dd>
            </div>)}
          </dl>}
          {current.fields.map(key => FIELD_BY_KEY[key]).filter(f => isVisible(f, form)).map(fieldNode)}
          {step === STEPS.length - 1 && <>
            {showErrors && Object.keys(errors).length > 0 && <Alert tone="danger" title="还有必填项没有完成">请按上方提示补充后再提交。</Alert>}
            {submitError && <SubmitError error={submitError} onReload={onReload} />}
          </>}


          <div className="apply__actions">
            <SaveState state={state} dirty={dirty} />
            {step > 0 && <button type="button" className="btn btn--ghost" onClick={() => go(step - 1)}>上一步</button>}
            {step < STEPS.length - 1
              ? <button type="button" className="btn btn--primary" onClick={next}><span>保存并继续</span> <i className="arrow">→</i></button>
              : <button type="button" className="btn btn--primary btn--lg" onClick={submit} disabled={submitting || state.status === 'conflict'}><span>{submitting ? '提交中…' : initial.application.status === 'rejected' ? '重新提交审核' : '提交申请'}</span>{!submitting && <i className="arrow">↗</i>}</button>}
          </div>
        </div>
      </div>
      <JoinGroupDialog open={groupOpen} onClose={() => setGroupOpen(false)} />
    </Page>
  )

  // Adds the pending custom skill and returns the form it produced, so callers that
  // validate right away (submit) see the committed value without waiting for a render.
  // There is deliberately no blur handler: it would commit half-finished IME composition.
  function addSkill() {
    const value = customSkill.trim()
    if (!value || form.skills.includes(value)) { setCustomSkill(''); return form }
    const nextForm = { ...form, skills: [...form.skills, value] }
    setForm(nextForm)
    setCustomSkill('')
    return nextForm
  }
}

function SubmitError({ error, onReload }) {
  const titles = { REGISTRATION_CLOSED: '当前不在报名开放期', VERSION_CONFLICT: '报名表已在其他页面更新', PROFILE_INCOMPLETE: '账号资料不完整', RATE_LIMITED: '操作太频繁' }
  const message = error.code === 'REGISTRATION_CLOSED' ? '内容已保存为草稿，报名开放后可以直接提交。' : errorMessage(error)
  return (
    <Alert tone="danger" title={titles[error.code] || '提交失败'} action={error.code === 'VERSION_CONFLICT' ? <button type="button" className="btn btn--ghost btn--sm" onClick={onReload}>载入最新内容</button> : null}>
      {message}
    </Alert>
  )
}

function SaveState({ state, dirty }) {
  let text, danger = false
  if (state.status === 'saving') text = '保存中…'
  else if (state.status === 'invalid') { text = '有内容不符合要求，修改后才能保存'; danger = true }
  else if (state.status === 'error' && state.error instanceof ApiError) {
    danger = true
    text = state.error.code === 'RATE_LIMITED' ? `保存太频繁，${state.error.retryAfter || 60} 秒后自动重试` : state.error.status === 0 || state.error.status >= 500 ? '网络中断，未能保存，稍后自动重试' : errorMessage(state.error)
  } else if (state.status === 'conflict') { text = '自动保存已暂停'; danger = true }
  else if (dirty) text = '有未保存的修改'
  else if (state.savedAt) text = `● 已自动保存 · ${formatTime(state.savedAt)}`
  else text = '草稿会自动保存'
  // Replace the text's own container, never a text node detached by browser translation.
  return <span className="saved" role="status" aria-live="polite"><span key={text} className={danger ? 'danger' : undefined}>{text}</span></span>
}

function TextInput({ label, name, form, set, errors, required, hint, fieldClass, ...rest }) {
  return (
    <Field label={label} required={required} hint={hint} hintAbove error={errors[name]} className={fieldClass}>
      <input className="input" name={name} data-field={name} value={form[name]} maxLength={LIMITS[name]} onChange={e => set(name, e.target.value)} {...rest} />
    </Field>
  )
}

function TextArea({ label, name, form, set, errors, required, placeholder, hint, fieldClass }) {
  return (
    <Field label={label} required={required} hint={hint} hintAbove error={errors[name]} count={form[name].length} max={LIMITS[name]} className={fieldClass}>
      <textarea className="textarea" name={name} data-field={name} value={form[name]} maxLength={LIMITS[name]} placeholder={placeholder} onChange={e => set(name, e.target.value)} />
    </Field>
  )
}

// 报名表单选：已展开的原生 radio 标签组，外观与技能多选标签一致；整块可点、可键盘操作。
function RadioField({ field: f, value, error, onChange }) {
  return (
    <fieldset className={`field ${error ? 'field--invalid' : ''}`} data-field-group={f.key}>
      <legend className="field__label"><span>{f.label}</span>{f.required && <span className="req">*</span>}</legend>
      {f.description && <p className="field__hint">{f.description}</p>}
      <div className="choices choices--radio">
        {f.options.map((o, i) => <label className="choice" key={o}>
          <input type="radio" name={f.key} value={o} checked={selectOptionFor(f.key, value) === o} data-field={i === 0 ? f.key : undefined} onChange={() => onChange(o)} />
          <span>{optionLabel(f.key, o)}</span>
        </label>)}
      </div>
      {error && <span className="field__error">{error}</span>}
    </fieldset>
  )
}

export function EventCard() {
  return (
    <aside className="card card--accent apply__aside">

      <h2 className="ui-h3">Hackathon Platform</h2>
      <dl className="kv">
        <dt>时间</dt><dd>时间待公布</dd>
        <dt>地点</dt><dd>地点待公布</dd>
        <dt>命题</dt><dd>开放创新项目</dd>
        <dt>流程</dt><dd>报名 → 审核 → 确认</dd>
      </dl>

    </aside>
  )
}
