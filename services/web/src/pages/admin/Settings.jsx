import GroupQr from '../../components/GroupQr'
import ApplicationText from '../../components/ApplicationText'
import { useCallback, useEffect, useState } from 'react'
import { useBlocker } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, ConfirmDialog, Field, Loading, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import * as exports from '../../lib/exports'
import { formatFull, fromLocalInput, timeZoneName, toLocalInput } from '../../lib/format'

const PERIODS = [
  { title: '报名期', start: 'registrationStartTime', end: 'registrationEndTime' },
  { title: '作品提交期', start: 'submissionsStartTime', end: 'submissionsEndTime' },
]
const TIMES = PERIODS.flatMap(p => [p.start, p.end])
const SWITCHES = [
  { key: 'published', label: '发布活动' },
  { key: 'galleryOpen', label: '开放作品展厅' },
]

// Every organiser export lives here rather than on the individual admin pages.
const EXPORTS = [
  { key: 'applications', title: '报名表', run: exports.applications },
  { key: 'checkIn', title: '签到名单', run: exports.checkIn },
  { key: 'teams', title: '团队与作品', run: exports.teams },
  { key: 'unteamed', title: '未组队选手', run: exports.unteamed, empty: '所有已确认参赛的选手都已组队' },
  { key: 'members', title: '成员与权限', run: exports.members },
  { key: 'prelim', title: '初赛结果', run: () => exports.results('prelim'), empty: '暂无初赛结果' },
  { key: 'resources', title: '参赛资源领取记录', run: exports.resources, empty: '还没有参赛资源领取记录' },
  { key: 'loans', title: '硬件借还记录', run: exports.loans },
  { key: 'operations', title: '硬件操作记录', run: exports.operations, empty: '还没有操作记录' },
]

function DataExports() {
  const toast = useToast()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  async function run(item) {
    setBusy(item.key); setError(null)
    try { if ((await item.run()) === 0 && item.empty) toast(item.empty) } catch (e) { setError({ key: item.key, e }) } finally { setBusy(null) }
  }
  return (
    <section className="card stack" aria-labelledby="exports-title">
      <h2 id="exports-title" className="ui-h3">数据导出</h2>
      {EXPORTS.map(item => (
        <div key={item.key} className="row">
          <b className="fg">{item.title}</b>
          <span className="toolbar__spacer" />
          <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => run(item)}>{busy === item.key ? '导出中…' : '导出 CSV'}</button>
        </div>
      ))}
      {error && <Alert tone="danger" title={`${EXPORTS.find(x => x.key === error.key).title}导出失败`}>{errorMessage(error.e)}</Alert>}
    </section>
  )
}

const NOTICE_FIELDS = ['ddcAdmissionTitle', 'ddcAdmissionBody', 'ddcAdmissionGroupLink', 'ddcRejectionTitle', 'ddcRejectionBody', 'ddcWaitlistTitle', 'ddcWaitlistBody']
const formOf = s => ({ ...Object.fromEntries(NOTICE_FIELDS.map(k => [k, s[k] || ''])), ...Object.fromEntries(TIMES.map(k => [k, toLocalInput(s[k])])), published: !!s.published, galleryOpen: !!s.galleryOpen })

// Only fields that differ from what was loaded are sent; the API validates just those periods.
export function settingsChanges(loaded, form) {
  const changes = {}, errors = {}
  const base = formOf(loaded)
  for (const k of NOTICE_FIELDS) if (form[k] !== base[k]) { changes[k] = form[k]; if (!form[k]?.trim()) errors[k] = '请填写内容' }
  for (const k of TIMES) if (form[k] !== base[k]) changes[k] = fromLocalInput(form[k])
  for (const k of ['published', 'galleryOpen']) if (form[k] !== base[k]) changes[k] = form[k]
  for (const p of PERIODS) {
    if (!(p.start in changes) && !(p.end in changes)) continue
    const start = fromLocalInput(form[p.start]), end = fromLocalInput(form[p.end])
    if (!start) errors[p.start] = '请填写开始时间'
    if (!end) errors[p.end] = '请填写结束时间'
    if (start && end && Date.parse(start) >= Date.parse(end)) errors[p.end] = '结束时间须晚于开始时间'
    // Send both ends so the period is complete even if only one end was edited.
    if (start && end) { changes[p.start] = start; changes[p.end] = end }
  }
  return { changes, errors }
}

function registrationState(s) {
  const now = Date.parse(s.serverTime) || Date.now()
  if (!s.published) return { tone: 'warn', text: '活动未发布，报名者不能提交申请' }
  if (!s.registrationStartTime || !s.registrationEndTime) return { tone: 'warn', text: '尚未设置报名期' }
  if (now < Date.parse(s.registrationStartTime)) return { tone: 'info', text: `报名将于 ${formatFull(s.registrationStartTime)} 开放` }
  if (now > Date.parse(s.registrationEndTime)) return { tone: 'info', text: `报名已于 ${formatFull(s.registrationEndTime)} 截止` }
  return { tone: 'ok', text: `报名开放中，${formatFull(s.registrationEndTime)} 截止` }
}

export default function Settings() {
  const toast = useToast()
  const [loaded, setLoaded] = useState(null)
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const [showErrors, setShowErrors] = useState(false)
  const [busy, setBusy] = useState(false)
  // Switching 发布活动 off closes registration and hides the gallery and results, so it asks first.
  const [unpublishing, setUnpublishing] = useState(false)

  const load = useCallback(async () => {
    try {
      const s = await ddc.settings()
      setLoaded(s); setForm(formOf(s)); setError(null); setShowErrors(false)
      return s
    } catch (e) { setError(e) }
  }, [])
  useEffect(() => { load() }, [load])

  const { changes, errors } = loaded && form ? settingsChanges(loaded, form) : { changes: {}, errors: {} }
  const dirty = Object.keys(changes).length > 0
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (error) return <Page wide><Alert tone="danger" title="无法加载活动设置" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!form) return <Page wide><Loading /></Page>

  const state = registrationState(loaded)

  async function save(e) {
    e?.preventDefault()
    setShowErrors(true); setSaveError(null)
    if (Object.keys(errors).length || busy) return false
    if (!dirty) return true
    setBusy(true)
    try {
      const result = await ddc.saveSettings(changes, loaded.version)
      // The write has succeeded; do not make a second read a condition for leaving.
      const next = { ...loaded, ...changes, ...result }
      setLoaded(next); setForm(formOf(next))
      // Let the current page's Topbar pick up gallery/publish toggles without waiting for its poll.
      window.dispatchEvent(new Event('ddc:settings-updated'))
      toast('活动设置已保存')
      return true
    } catch (err) {
      setSaveError(err)
      // Keep the local edits. A retry uses the latest version, while untouched fields
      // follow the latest settings instead of overwriting another organiser's changes.
      if (err.code === 'VERSION_CONFLICT') {
        try {
          const latest = await ddc.settings()
          const base = formOf(loaded)
          setLoaded(latest)
          setForm({ ...formOf(latest), ...Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== base[k])) })
        } catch { /* Keep the existing draft and version if the refresh also fails. */ }
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page wide>
      <div className="settings">
      <form className="settings" onSubmit={save} noValidate>
        <div className="page-head">
          <div><h1 className="ui-h2">活动设置</h1></div>
        </div>
        <Alert tone={state.tone} title={state.text}>服务器时间 {formatFull(loaded.serverTime)}（{timeZoneName()}）</Alert>
        {saveError && <Alert tone="danger" title="设置没有保存">{saveError.code === 'VERSION_CONFLICT' ? '设置已被其他管理员修改，请核对后重试。' : errorMessage(saveError)}</Alert>}

        {PERIODS.map(p => (
          <section key={p.title} className="card stack" aria-labelledby={`${p.start}-title`}>
            <h2 id={`${p.start}-title`} className="ui-h3">{p.title}</h2>
            <div className="two">
              {[[p.start, '开始时间'], [p.end, '结束时间']].map(([k, label]) => (
                <Field key={k} label={label} error={showErrors ? errors[k] : undefined}>
                  <input className="input" type="datetime-local" value={form[k]} disabled={busy} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
                </Field>
              ))}
            </div>
          </section>
        ))}

        <section className="card stack" aria-labelledby="switches-title">
          <h2 id="switches-title" className="ui-h3">开关</h2>
          {SWITCHES.map(s => (
            <label key={s.key} className="check">
              <input type="checkbox" checked={form[s.key]} disabled={busy} onChange={e => { if (s.key === 'published' && !e.target.checked) setUnpublishing(true); else setForm(f => ({ ...f, [s.key]: e.target.checked })) }} />
              <span><b className="fg">{s.label}</b></span>
            </label>
          ))}
        </section>

        <DataExports />
        <section className="card stack" id="admission-template" aria-labelledby="admission-template-title">
          <h2 id="admission-template-title" className="ui-h3">录取通知模板</h2>
          <Field label="通知标题" error={showErrors ? errors.ddcAdmissionTitle : undefined}><input className="input" value={form.ddcAdmissionTitle} maxLength={100} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcAdmissionTitle: e.target.value }))} /></Field>
          <Field label="通知正文" error={showErrors ? errors.ddcAdmissionBody : undefined}><textarea className="textarea" rows={14} value={form.ddcAdmissionBody} maxLength={800} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcAdmissionBody: e.target.value }))} /><span className="field__hint">{'{姓名}'} 自动替换为选手姓名，{'{入群链接}'} 自动替换为下方链接。</span></Field>
          <Field label="正式选手群链接" error={showErrors ? errors.ddcAdmissionGroupLink : undefined}><input className="input" type="url" value={form.ddcAdmissionGroupLink} maxLength={300} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcAdmissionGroupLink: e.target.value }))} /></Field>
          <details><summary>预览录取通知</summary><div className="card stack" style={{ marginTop: 16, overflowWrap: 'anywhere' }}><h3>{form.ddcAdmissionTitle}</h3><p className="prewrap"><ApplicationText>{form.ddcAdmissionBody.replaceAll('{姓名}', '选手姓名').replaceAll('{入群链接}', form.ddcAdmissionGroupLink)}</ApplicationText></p><GroupQr link={form.ddcAdmissionGroupLink} /></div></details>
          <p className="muted small">保存后用于后续录取通知；历史通知不变。</p>
        </section>

        <section className="card stack" id="waitlist-template" aria-labelledby="waitlist-template-title">
          <h2 id="waitlist-template-title" className="ui-h3">候补通知模板</h2>
          <Field label="候补通知标题" error={showErrors ? errors.ddcWaitlistTitle : undefined}><input className="input" value={form.ddcWaitlistTitle} maxLength={100} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcWaitlistTitle: e.target.value }))} /></Field>
          <Field label="候补通知正文" error={showErrors ? errors.ddcWaitlistBody : undefined}><textarea className="textarea" rows={10} value={form.ddcWaitlistBody} maxLength={800} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcWaitlistBody: e.target.value }))} /><span className="field__hint">{'{姓名}'} 自动替换为选手姓名。</span></Field>
          <details><summary>预览候补通知</summary><div className="card stack" style={{ marginTop: 16, overflowWrap: 'anywhere' }}><h3>{form.ddcWaitlistTitle}</h3><p className="prewrap"><ApplicationText>{form.ddcWaitlistBody.replaceAll('{姓名}', '选手姓名')}</ApplicationText></p></div></details>
        </section>

        <section className="card stack" id="rejection-template" aria-labelledby="rejection-template-title">
          <h2 id="rejection-template-title" className="ui-h3">不录取通知模板</h2>
          <p className="muted small">用于“直接不通过，不允许再次提交”；退回补充资料使用独立文案。</p>
          <Field label="不录取通知标题" error={showErrors ? errors.ddcRejectionTitle : undefined}><input className="input" value={form.ddcRejectionTitle} maxLength={100} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcRejectionTitle: e.target.value }))} /></Field>
          <Field label="不录取通知正文" error={showErrors ? errors.ddcRejectionBody : undefined}><textarea className="textarea" rows={14} value={form.ddcRejectionBody} maxLength={800} disabled={busy} onChange={e => setForm(f => ({ ...f, ddcRejectionBody: e.target.value }))} /><span className="field__hint">{'{姓名}'} 自动替换为选手姓名。</span></Field>
          <details><summary>预览不录取通知</summary><div className="card stack" style={{ marginTop: 16, overflowWrap: 'anywhere' }}><h3>{form.ddcRejectionTitle}</h3><p className="prewrap"><ApplicationText>{form.ddcRejectionBody.replaceAll('{姓名}', '选手姓名')}</ApplicationText></p></div></details>
        </section>

        <div className="apply__actions">
          <span className="saved">{dirty ? `${Object.keys(changes).length} 项修改未保存` : '没有未保存的修改'}</span>
          <button type="button" className="btn btn--ghost" disabled={!dirty || busy} onClick={() => { setForm(formOf(loaded)); setShowErrors(false) }}>还原</button>
          <button type="submit" className="btn btn--primary" disabled={!dirty || busy}>{busy ? '保存中…' : '保存设置'}</button>
        </div>
      </form>
      <ConfirmDialog open={unpublishing} title="关闭发布活动？" confirmLabel="关闭发布" tone="danger"
        onConfirm={() => { setForm(f => ({ ...f, published: false })); setUnpublishing(false) }} onCancel={() => setUnpublishing(false)}>
      </ConfirmDialog>
      <ConfirmDialog open={blocker.state === 'blocked'} title="设置尚未保存" confirmLabel="保存并继续" cancelLabel="放弃修改" busy={busy}
        confirmDisabled={Object.keys(errors).length > 0} onConfirm={async () => { if (await save()) blocker.proceed() }} onCancel={() => blocker.proceed()} onDismiss={() => blocker.reset()}>
        {Object.keys(errors).length > 0 && <p>请先修正时间设置。</p>}
        {saveError && <Alert tone="danger" title="保存失败">{saveError.code === 'VERSION_CONFLICT' ? '设置刚被其他管理员修改，请返回核对后重试。' : errorMessage(saveError)}</Alert>}
      </ConfirmDialog>
      </div>
    </Page>
  )
}
