import { PolicyDialog } from '../components/ConsentField'
import documents from '../registration-terms.json'
import { PUBLIC_GUIDES_ENABLED } from '../lib/config'
import { useEventAvailability } from '../lib/use-event-availability'
import { ProjectCardBody } from '../components/ProjectCard'
import ProjectReadme from '../components/ProjectReadme'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { BoothBadge } from '../components/Booth'
import { BaselineCompare } from '../components/BaselineCompare'
import RegistrationDetails from '../components/RegistrationDetails'
import * as ddc from '../lib/ddc'
import { Page } from '../components/Shell'
import { Alert, ConfirmDialog, Empty, Field, Loading, useToast } from '../components/ui'
import { errorMessage } from '../lib/api'
import * as flow from '../lib/flow'
import { formatFull, formatTime, personName } from '../lib/format'
import { EVIDENCE, FILE_TYPES, IMAGE_TYPES, LABELS, LIMITS, MAX_FILES, MAX_TECH, PLATFORMS, REQUIRED_ON_SUBMIT, TRACKS, fileProblem, formFrom, formatSize, saveErrors, sectionState, sharedVideo, submitErrors, windowState } from '../lib/project'

// Scroll to a section, then move the focus to its first missing field (buttons and
// inputs are focusable; the scroll keeps the section heading in view).
function jumpToSection(section) {
  document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const first = section.missing[0]
  if (!first) return
  setTimeout(() => {
    const el = document.querySelector(`[data-field="${first}"]`)
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, 350)
}

// The team's project: the captain edits and submits it; other members read it.
const teamTerms = documents.terms.teamAuthorization

const FIELD_HINTS = {
  summary: '给谁用、解决什么问题、现在能做什么（200 字内，展厅卡片与社区案例共用）',
  priorWork: '参赛前已有的代码、硬件或项目基础；现场从零开始可直接填「从零开始」',
  onsiteWork: '黑客松现场实际开发完成的功能与实机进展',
  rdkPlan: '使用了哪些平台、设备或开发工具？说明它们在作品中的具体用途。',
  aiNativePlan: 'AI 在作品中承担了什么功能，如何触发、输入输出是什么（或开发联调中的 AI 提效证据）',
  source: '必填：公开 GitHub 仓库（源码无需完全公开，仓库根目录 README 即项目介绍与复现说明；末尾请勿带 .git）',
  demo: '选填：可填直接打开的在线 Web 演示、上位机看板、在线文档或补充视频链接；纯硬件作品留空即可',
  video: '必填：请填写公开可访问的演示视频链接。',
}

function cleanGithubUrl(value) {
  const trimmed = (value || '').trim()
  if (!/^https?:\/\/github\.com\//i.test(trimmed)) return value
  return trimmed.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').replace(/\.git$/i, '')
}

export default function Project() {
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const load = useCallback(async () => {
    try { const s = await flow.state(); setState(s); setLoadError(null); return s } catch (e) { setLoadError(e) }
  }, [])
  useEffect(() => { load() }, [load])

  if (loadError) return <Page className="participant-ui participant-project"><Alert tone="danger" title="无法加载作品" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(loadError)}</Alert></Page>
  if (!state) return <Page className="participant-ui participant-project"><Loading /></Page>
  if (!state.myTeam) {
    return <Page className="participant-ui participant-project"><div className="page-head"><h1 className="ui-title">我的作品</h1><GuideLink /></div><Empty mark="—" title="先组队，再提交作品"><Link to="/team">去组队</Link></Empty></Page>
  }
  const win = windowState(state.window)
  const editable = state.eligible && state.myTeam.isMember && win.open && !state.project?.ddcJudgingLocked
  return editable
    ? <ProjectEditor key={state.myTeam._id} state={state} reload={load} win={win} />
    : <ProjectView state={state} win={win} />
}

function WindowAlert({ state, win }) {
  const w = state.window
  const range = w?.start && w?.end ? `${formatFull(w.start)} – ${formatFull(w.end)}` : ''
  if (win.open) return <Alert tone="info" title={win.text}>{range && `提交期 ${range}`}</Alert>
  return <Alert tone="warn" title={win.text}>{range ? `提交期 ${range}。` : ''}</Alert>
}

function StatusLine({ project }) {
  if (!project) return <span className="badge badge--draft">未创建</span>
  const published = project.ddcPublicationStatus === 'published'
  return (
    <div className="row">
      <span className={`badge ${published ? 'badge--confirmed' : 'badge--draft'}`}>{published ? '已提交' : '草稿'}</span>
      {published && <span className="muted small">{!project.ddcGalleryApproved ? '待组织方确认后公开发布' : project.ddcGalleryHasUnapprovedChanges ? '已公开 · 新修改待确认同步' : '已公开发布'}</span>}
      {project.ddcExcluded && <span className="badge badge--rejected">已移出评审</span>}
      <span className="mono muted small">rev {project.ddcRevision || 0}</span>
      {project.updatedAt && <span className="muted small">更新于 {formatFull(project.updatedAt)}</span>}
    </div>
  )
}

// The V12 save indicator: a 6px status dot plus one line of text, in the page head.
function SaveIndicator({ busy, error, dirty, savedAt, project }) {
  const state = busy === 'save' ? 'is-saving' : error ? 'is-error' : dirty ? 'is-dirty' : ''
  const text = busy === 'save' ? '正在保存…' : error ? '保存未完成，请重试' : dirty ? '有修改，等待自动保存' : savedAt ? `已保存 · ${formatTime(savedAt)}` : project ? '已保存' : '填写后自动保存'
  return <div className={`save-indicator ${state}`} role="status" aria-live="polite">{text}</div>
}

function ProjectEditor({ state, reload, win }) {
  const toast = useToast()
  const [project, setProject] = useState(state.project)
  const [files, setFiles] = useState(state.files || [])
  const [form, setForm] = useState(() => formFrom(state.project))
  const [saved, setSaved] = useState(() => formFrom(state.project))
  const [savedAt, setSavedAt] = useState(null)
  const [termsOpen, setTermsOpen] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [techInput, setTechInput] = useState('')
  const [github, setGithub] = useState({})
  const githubSequence = useRef(0)
  async function checkGithub(overrideSource) {
    const source = (typeof overrideSource === 'string' ? overrideSource : form.source).trim(), sequence = ++githubSequence.current
    if (!source) { setGithub({}); return }
    setGithub({ source, loading: true })
    try { await flow.checkGithub(source); if (sequence === githubSequence.current && latest.current.source.trim() === source) setGithub({ source, valid: true }) }
    catch (error) { if (sequence === githubSequence.current && latest.current.source.trim() === source) setGithub({ source, error: errorMessage(error) }) }
  }
  const fileInput = useRef(null)
  const flight = useRef(null)
  const latest = useRef(form)
  latest.current = form
  const [registration, setRegistration] = useState(null)
  const revision = project?.ddcRevision || 0
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const published = project?.ddcPublicationStatus === 'published'
  // Required-field messages wait for the first save or submit; format and length errors show at once.
  const errors = showErrors ? submitErrors(form, files) : tried ? saveErrors(form, project) : formatErrors(form, project)
  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setError(e => e?.code === 'VERSION_CONFLICT' ? e : null) }

  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Pick up revision and attachments from the server without touching unsaved edits.
  const refresh = async ({ resetForm = false } = {}) => {
    const s = await reload()
    if (!s) return null
    setProject(s.project); setFiles(s.files || [])
    if (resetForm) { setForm(formFrom(s.project)); setSaved(formFrom(s.project)) }
    return s
  }

  async function save(rev = revision) {
    if (flight.current) return flight.current
    const snapshot = structuredClone(latest.current)
    const request = flow.saveProject(snapshot, rev).then(r => {
      setProject(r.project); setSaved(formFrom(r.project)); setSavedAt(new Date())
      // A delayed save must never erase text entered while it was in flight.
      setForm(current => JSON.stringify(current) === JSON.stringify(snapshot) ? formFrom(r.project) : current)
      return r.project
    })
    flight.current = request
    try { return await request } finally { flight.current = null }
  }

  useEffect(() => {
    if (!dirty || busy || error || Object.keys(saveErrors(form, project)).length) return
    const timer = setTimeout(() => {
      setBusy('save')
      save().catch(setError).finally(() => setBusy(null))
    }, 1000)
    return () => clearTimeout(timer)
  }, [form, dirty, busy, error, revision])

  useEffect(() => {
    if (!dirty) return
    const guard = e => {
      const a = e.target.closest?.('a[href]')
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || a.target === '_blank') return
      const to = new URL(a.href, location.href)
      if (to.pathname === location.pathname && to.search === location.search) return
      if (!window.confirm('还有未保存的修改，确定离开？')) { e.preventDefault(); e.stopPropagation() }
    }
    document.addEventListener('click', guard, true)
    return () => document.removeEventListener('click', guard, true)
  }, [dirty])

  async function act(name, fn) {
    setBusy(name); setError(null)
    try { return await fn() } catch (e) { setError(e); return null } finally { setBusy(null) }
  }

  function commitPendingTech(baseForm = latest.current) {
    const parts = techInput.split(/[,，、]/).map(s => s.trim()).filter(Boolean)
    if (!parts.length) return baseForm
    const nextTech = [...baseForm.technologies]
    for (const v of parts) {
      if (v.length <= 60 && !nextTech.includes(v) && nextTech.length < MAX_TECH) nextTech.push(v)
    }
    setTechInput('')
    if (nextTech.length === baseForm.technologies.length) return baseForm
    const nextForm = { ...baseForm, technologies: nextTech }
    latest.current = nextForm
    setForm(nextForm)
    return nextForm
  }

  const onSave = () => {
    const current = commitPendingTech()
    setTried(true)
    if (Object.keys(saveErrors(current, project)).length) return
    return act('save', async () => { await save(); toast(published ? '作品修改已保存' : '作品草稿已保存') })
  }

  function onSubmit() {
    const current = commitPendingTech()
    setShowErrors(true)
    if (Object.keys(submitErrors(current, files)).length) return
    setConfirm({
      kind: 'submit', title: '提交作品？', label: '提交作品',
      body: '首次提交后团队将永久锁定：成员不能再加入或退出，团队信息与分工也不能再修改；作品内容和附件在提交期结束前仍可以继续修改。提交即表示你已代表参赛团队阅读并同意《团队作品展示与宣传授权协议》。',
    })
  }

  async function confirmed() {
    const c = confirm
    setConfirm(null)
    if (c.kind === 'submit') {
      await act('submit', async () => {
        const p = dirty || !project ? await save() : project
        const r = await flow.submitProject(p.ddcRevision)
        setProject(r.project); setSaved(formFrom(r.project)); setForm(formFrom(r.project))
        toast('作品已提交')
      })
    }
    if (c.kind === 'remove') {
      await act('remove:' + c.file._id, async () => { await flow.removeFile(c.file._id, revision); await refresh(); toast('附件已删除') })
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const problem = fileProblem(file, files.length)
    if (problem) { setError({ message: problem }); return }
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    const isImg = IMAGE_TYPES.includes(ext)
    await act('upload', async () => {
      const p = dirty || !project ? await save() : project
      const uploaded = await flow.uploadFile(p._id, p.ddcRevision, file)
      const s = await refresh()
      const hasValidCover = s?.files?.some(f => f._id === latest.current.coverFileId && IMAGE_TYPES.includes((f.name.split('.').pop() || '').toLowerCase()))
      if (isImg && uploaded?.id && !hasValidCover) {
        set('coverFileId', uploaded.id)
        toast(`${file.name} 已上传并自动选为作品封面`)
      } else {
        toast(`${file.name} 已上传`)
      }
    })
  }

  function addTech() {
    commitPendingTech()
  }

  const conflict = error?.code === 'VERSION_CONFLICT'
  const text = (k, rows) => (
    <Field key={k} label={k === 'demo' ? '演示链接（选填）' : LABELS[k]} hint={FIELD_HINTS[k]} required={k === 'name' || REQUIRED_ON_SUBMIT.includes(k)} error={errors[k]} count={form[k].length} max={LIMITS[k]}>
      {rows ? <textarea className="textarea" rows={rows} data-field={k} value={form[k]} maxLength={LIMITS[k]} onChange={e => set(k, e.target.value)} />
        : <input className="input" data-field={k} onBlur={k === 'source' ? () => {
            const cleaned = cleanGithubUrl(form.source)
            if (cleaned !== form.source) { latest.current = { ...latest.current, source: cleaned }; set('source', cleaned) }
            checkGithub(cleaned)
          } : undefined} value={form[k]} maxLength={LIMITS[k]} onPaste={k === 'video' ? e => {
            const url = sharedVideo(e.clipboardData.getData('text'))
            if (url) { e.preventDefault(); set(k, url) }
          } : k === 'source' ? e => {
            const pasted = e.clipboardData.getData('text')
            const cleaned = cleanGithubUrl(pasted)
            if (cleaned !== pasted && /^https:\/\/github\.com\//i.test(cleaned)) { e.preventDefault(); latest.current = { ...latest.current, source: cleaned }; set('source', cleaned) }
          } : undefined} onChange={e => set(k, k === 'video' ? sharedVideo(e.target.value) || e.target.value : e.target.value)} />}
    </Field>
  )
  // Live section completion from the real submit rules, independent of when errors show.
  const sections = sectionState(submitErrors(form, files), files.length)
  const imageFiles = files.filter(f => IMAGE_TYPES.includes((f.name.split('.').pop() || '').toLowerCase()))
  const currentSaveErrors = saveErrors(form, project)
  const needBasicBeforeUpload = !form.name.trim() || !form.track
  const uploadBlockReason = needBasicBeforeUpload
    ? '请先在上方「01 基本信息」填写作品名称并选择项目分类，即可上传附件与封面图片'
    : Object.keys(currentSaveErrors).length > 0
      ? `请先修正表单中的格式问题（${Object.values(currentSaveErrors)[0]}）后再上传文件`
      : ''
  const uploadDisabled = files.length >= MAX_FILES || !!busy || !!Object.keys(currentSaveErrors).length || conflict
  const missingSummary = showErrors ? [...new Set([...Object.keys(errors), ...(!files.length ? ['files'] : [])])].map(k => ({ ...LABELS, files: '项目附件' }[k] || k)) : []
  return (
    <Page className="participant-ui participant-project">
      <div className="page-head">
        <div>
          <div className="row wrap"><h1 className="ui-title">我的作品</h1><StatusLine project={project} /><BoothBadge booth={state.myTeam.booth} /></div>
        </div>
        <div className="project-head-actions"><GuideLink /><SaveIndicator busy={busy} error={error} dirty={dirty} savedAt={savedAt} project={project} /></div>
      </div>
            <WindowAlert state={state} win={win} />
      {conflict && (
        <Alert tone="warn" title="作品已在其他页面更新" action={<>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => act('reload', () => refresh({ resetForm: true }))}>载入最新内容</button>
        </>}>本次修改尚未保存。请先复制要保留的文字，再载入队友的最新版本。</Alert>
      )}
      {error && !conflict && <Alert tone="danger" title="操作没有完成">{error.code ? errorMessage(error) : error.message}</Alert>}

      <div className="project-layout project-layout--editor"><div className="project-editor-main">
      <section id="project-basic" className="card form-section" aria-labelledby="basic-title">
        <div className="form-title"><span aria-hidden="true">01</span><h2 id="basic-title">基本信息</h2></div>
        <div className="two">
          {text('name')}
          <Field label={LABELS.track} required error={errors.track}>
            <select className="select" data-field="track" value={form.track} onChange={e => set('track', e.target.value)}>
              <option value="">请选择</option>
              {TRACKS.map(t => <option key={t}>{t}</option>)}
            </select>
          </Field>
        </div>
        <fieldset className={`field ${errors.platforms ? 'field--invalid' : ''}`}>
          <legend className="field__label">{LABELS.platforms}<span className="req">*</span></legend>
          <div className="choices">
            {PLATFORMS.map(p => (
              <label className="choice" key={p}>
                <input type="checkbox" checked={form.platforms.includes(p)} onChange={e => set('platforms', e.target.checked ? [...form.platforms, p] : form.platforms.filter(x => x !== p))} />
                <span>{p}</span>
              </label>
            ))}
          </div>

          {errors.platforms && <span className="field__error">{errors.platforms}</span>}
        </fieldset>
        {text('summary', 3)}

        {form.summary.length > LIMITS.summary && <Alert tone="warn" title="简介超过 200 字">提交前请精简至 200 字以内。</Alert>}
        <fieldset className={`field ${errors.technologies ? 'field--invalid' : ''}`}>
          <legend className="field__label">{LABELS.technologies}<span className="req">*</span></legend>
          {form.technologies.length > 0 && (
            <div className="choices">
              {form.technologies.map(t => (
                <button key={t} type="button" className="tag-chip" onClick={() => set('technologies', form.technologies.filter(x => x !== t))} aria-label={`删除标签 ${t}`}>{t}<span aria-hidden="true">×</span></button>
              ))}
            </div>
          )}
          <div className="inline-add">
            <input className="input" data-field="technologies" value={techInput} maxLength={60} placeholder="如 Robotics、ROS 2、YOLO，输入后按回车或点添加" aria-label="添加技术标签"
              onChange={e => setTechInput(e.target.value)} onBlur={() => { if (techInput.trim()) commitPendingTech() }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addTech() } }} />
            <button type="button" className="btn btn--ghost btn--sm" onClick={addTech} disabled={!techInput.trim() || form.technologies.length >= MAX_TECH}>添加</button>
          </div>
          <span className="field__hint">{form.technologies.length} / {MAX_TECH}</span>
          {errors.technologies && <span className="field__error">{errors.technologies}</span>}
        </fieldset>
        {project?.description && <details className="project-legacy-description"><summary>查看原补充说明</summary><p className="prewrap">{project.description}</p></details>}

        {project?.punchline && project.punchline !== form.summary && <details className="field__hint"><summary>查看原一句话简介</summary><p className="prewrap">{project.punchline}</p></details>}
      </section>

      <section id="project-evidence" className="card form-section" aria-labelledby="evidence-title">
        <div className="form-title"><span aria-hidden="true">02</span><h2 id="evidence-title">开发证据</h2></div>
        <BaselineCompare baseline={state.registrationBaseline} evidence={form} />
        <div className="evidence-grid">{EVIDENCE.map(k => text(k, 4))}</div>
      </section>

      <section id="project-files" className="card form-section" aria-labelledby="files-title">
        <div className="form-title"><span aria-hidden="true">03</span><h2 id="files-title">链接、附件与授权</h2></div>
        {text('source')}
        {github.source === form.source.trim() && <div role="status" aria-live="polite" className="small">{github.loading ? '正在校验 GitHub 仓库…' : github.valid ? '已通过：公开仓库，包含 README' : github.error ? <span className="field__error">{github.error} <button type="button" className="btn btn--ghost btn--sm" onClick={checkGithub}>重新校验</button></span> : null}</div>}
        {project?.source && project.source === form.source.trim() && <div className="project-readme-preview"><ProjectReadme key={project._id + project.source} projectId={project._id} source={project.source} /></div>}
        <div className="two">{text('demo')}{text('video')}</div>
        <fieldset className={`field ${errors.cover ? 'field--invalid' : ''}`}>
          <legend className="field__label">{LABELS.cover}<span className="req">*</span></legend>
          {imageFiles.length ? (
            <div className="project-cover-choices">
              {imageFiles.map(f => (
                <CoverChoice key={f._id} file={f} selected={form.coverFileId === f._id} onChange={() => set('coverFileId', f._id)} />
              ))}
            </div>
          ) : (
            <div className="upload-zone" style={{ marginTop: 6 }}>
              <div>
                <b>请先上传图片附件，再选作作品封面</b>
                <p className="small">封面图片从下方「添加项目材料」已上传的 PNG、JPEG、WebP 图片中点选（推荐 1280 × 720 横图，不超过 5 MiB；上传首张图片将自动选为封面）。</p>
                {uploadBlockReason && <p className="field__error" style={{ marginTop: 4 }}>{uploadBlockReason}</p>}
              </div>
              <button type="button" className="btn btn--sm" disabled={uploadDisabled} onClick={() => fileInput.current?.click()}>{busy === 'upload' ? '上传中…' : <>上传封面图片 <span aria-hidden="true">↗</span></>}</button>
            </div>
          )}
          {errors.cover && <span className="field__error">{errors.cover}</span>}
        </fieldset>
        {imageFiles.length > 0 && <p className="field__hint">请从上方已上传的图片附件中点选一张作为作品封面（推荐 1280 × 720 横图，PNG / JPEG / WebP，不超过 5 MiB；卡片与详情页共用此图，如需新图可在下方继续上传）。</p>}
        <div className="file-head"><h3 className="card__title">附件</h3><span className="muted small">{files.length} / {MAX_FILES}</span></div>
        {!files.length ? <p className="project-files-empty">尚未添加附件</p> : (
          <ul className="inbox project-files">
            {files.map(f => {
              const isCover = form.coverFileId === f._id
              const lockCoverDelete = published && isCover
              return (
                <li key={f._id}>
                  <span className="file-icon" aria-hidden="true">{(f.name.split('.').pop() || '').slice(0, 4).toUpperCase()}</span>
                  <div className="grow"><div className="row wrap"><b className="break file-name">{f.name}</b>{isCover && <span className="badge badge--confirmed">当前封面</span>}</div><span className="mono muted small">{formatSize(f.size)} · {formatFull(f.createdAt)}{lockCoverDelete ? ' · 换选其他封面并保存后可删除' : ''}</span></div>
                  <div className="row">
                    <button type="button" className="btn btn--quiet btn--sm" onClick={() => act('download', () => flow.downloadFile(f._id, f.name))}>下载</button>
                    <button type="button" className="btn btn--danger btn--sm" disabled={!!busy || lockCoverDelete || (published && files.length <= 1)} onClick={() => setConfirm({ kind: 'remove', file: f, title: '删除附件？', label: '删除', body: `删除「${f.name}」后不能恢复。` })}>删除</button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {errors.files && <div><span className="field__error">{errors.files}</span></div>}
        <div className="upload-zone">
          <div>
            <b>添加项目材料（含封面图、文档或材料包）</b>
            <p className="small">图片（PNG / JPEG / WebP）不超过 5 MiB，PDF 不超过 10 MiB，ZIP 选填不超过 50 MiB；上传的图片可在上方选作封面</p>
            {uploadBlockReason && <p className="field__error" style={{ marginTop: 4 }}>{uploadBlockReason}</p>}
          </div>
          <input ref={fileInput} type="file" hidden accept={FILE_TYPES.map(t => '.' + t).join(',')} onChange={onFile} aria-label="选择附件" />
          <button type="button" className="btn btn--sm" data-field="files" disabled={uploadDisabled} onClick={() => fileInput.current?.click()}>{busy === 'upload' ? '上传中…' : <>选择文件 <span aria-hidden="true">↗</span></>}</button>
        </div>
        <fieldset className={`field ${errors.consent ? 'field--invalid' : ''}`}>
          <legend className="field__label">{LABELS.consent}<span className="req">*</span></legend>
          <div className="consent-block">
            <label className={`check ${errors.consent ? 'check--invalid' : ''}`}>
              <input type="checkbox" data-field="consent" checked={form.caseConsent} onChange={e => set('caseConsent', e.target.checked)} />
              <span>我已阅读、理解并代表参赛团队同意<button type="button" className="consent-terms-link" aria-haspopup="dialog" onClick={e => { e.preventDefault(); e.stopPropagation(); setTermsOpen(true) }}>《{teamTerms.shortTitle}》</button>（含作品公开展示、宣传推广与社区案例沉淀，并确认以公开仓库提供可复现代码）。</span>
            </label>
          </div>
          {errors.consent && <span className="field__error">{errors.consent}</span>}
        </fieldset>
        {termsOpen && <PolicyDialog title={teamTerms.title} markdown={teamTerms.markdown} onClose={() => setTermsOpen(false)} />}
      </section>

      <div className="draft-actions">
        <button type="button" className={published ? 'btn btn--primary' : 'btn'} disabled={!dirty || !!busy} onClick={onSave}>{busy === 'save' ? '保存中…' : published ? '保存修改' : '保存草稿'}</button>
        {published
          ? <span className="muted small">已提交，修改后需经组织方确认才能同步至公开展厅</span>
          : <button type="button" className="btn btn--primary" disabled={!!busy || conflict} onClick={onSubmit}>{busy === 'submit' ? '提交中…' : <>提交作品 <i className="arrow" aria-hidden="true">↗</i></>}</button>}
      </div>
      </div>
      <aside className="project-editor-sidebar"><section className="card">
        <h2>作品目录</h2>
        <nav className="section-nav" aria-label="作品内容导航">
          {sections.map(section => (
            <button key={section.id} type="button" onClick={() => jumpToSection(section)}>
              <span>{section.num} {section.title}</span>
              <b className={`num${section.done ? ' is-done' : ''}`} aria-label={section.done ? '已完成' : `还差 ${section.missing.length} 项`}>
                {section.done ? '✓ 完整' : `${section.total - section.missing.length}/${section.total}`}
              </b>
            </button>
          ))}
        </nav>
        <div className="separator" />
        <button type="button" className="text-link" onClick={() => act('registration', async () => setRegistration(await ddc.application()))}>查看我的报名内容 <span aria-hidden="true">↗</span></button>
      </section><ProjectPreview form={form} files={files} teamName={state.myTeam.name} /></aside></div>
      {registration && <RegistrationDetails application={registration.application} registrationId={registration.registrationId} onClose={() => setRegistration(null)} />}
      {showErrors && missingSummary.length > 0 && (
        <Alert tone="danger" title="还有内容没有完成" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => jumpToSection(sections.find(s => !s.done) || sections[0])}>去补充</button>}>还需补充：{missingSummary.join('、')}。</Alert>
      )}

      <ConfirmDialog open={!!confirm} title={confirm?.title} confirmLabel={confirm?.label} tone={confirm?.kind === 'remove' ? 'danger' : 'primary'} busy={!!busy} onConfirm={confirmed} onCancel={() => setConfirm(null)}>
        <p>{confirm?.body}</p>
      </ConfirmDialog>
    </Page>
  )
}

function formatErrors(form, original) {
  const errors = saveErrors(form, original)
  if (!form.name.trim()) delete errors.name
  if (!form.track) delete errors.track
  return errors
}

// Read-only: team members, or the captain outside the submission window.
function ProjectView({ state, win }) {
  const [error, setError] = useState(null)
  const p = state.project
  const form = formFrom(p)
  return (
    <Page className="participant-ui participant-project">
      <div className="page-head">
        <div><div className="row wrap"><h1 className="ui-title">我的作品</h1><StatusLine project={p} /><BoothBadge booth={state.myTeam.booth} /></div></div>
        <GuideLink />
      </div>
            <WindowAlert state={state} win={win} />
      
      {p?.ddcJudgingLocked && <Alert tone="info" title="作品已进入评审" />}
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      {!p ? <Empty mark="—" title="还没有作品草稿" /> : <>
        <BaselineCompare baseline={state.registrationBaseline} evidence={form} />
        <ProjectDetail form={form} />
        <ProjectReadme projectId={p._id} source={p.source} />
        <FileList files={state.files || []} onDownload={f => flow.downloadFile(f._id, f.name).catch(setError)} />
      </>}
    </Page>
  )
}

export function ProjectDetail({ form }) {
  const [termsOpen, setTermsOpen] = useState(false)
  return (
    <section className="card">
      <dl className="detail summary">
        {['name', 'track', 'platforms', 'summary', 'technologies', 'source', 'demo', 'video', 'description', ...EVIDENCE].filter(k => k !== 'description' || form[k]).map(k => (
          <div key={k}><dt>{LABELS[k]}</dt><dd>{k === 'technologies' || k === 'platforms' ? (form[k] || []).join('、') : form[k]}</dd></div>
        ))}
        <div><dt>{LABELS.consent}</dt><dd>{form.caseConsent ? '已同意' : '未确认'} <button type="button" className="consent-terms-link" aria-haspopup="dialog" onClick={() => setTermsOpen(true)}>《{teamTerms.shortTitle}》</button></dd></div>
      </dl>
      {termsOpen && <PolicyDialog title={teamTerms.title} markdown={teamTerms.markdown} onClose={() => setTermsOpen(false)} />}
    </section>
  )
}

export function FileList({ files, onDownload }) {
  return (
    <section className="card card--flush" aria-label="附件">
      <div className="notifications__head"><h2 className="card__title">附件</h2><span className="muted">{files.length} 个</span></div>
      {!files.length ? <Empty mark="0">没有附件。</Empty> : (
        <ul className="inbox">
          {files.map(f => (
            <li key={f._id}>
              <div><b className="break">{f.name}</b><span className="mono muted small">{formatSize(f.size)} · {formatFull(f.createdAt)}</span></div>
              <button type="button" className="btn btn--quiet btn--sm" onClick={() => onDownload(f)}>下载</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ProjectPreview({ form, files = [], teamName }) {
  const { galleryOpen } = useEventAvailability()
  const [cover, setCover] = useState(null)
  const file = files.find(f => f._id === form.coverFileId)
  useEffect(() => {
    let active = true, url
    setCover(null)
    if (file) Promise.resolve(flow.fileBlob(file._id, file.name)).then(blob => { if (active) { url = URL.createObjectURL(blob); setCover(url) } }).catch(() => {})
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [file?._id, file?.name])
  return <aside className="project-preview" aria-label="作品展示预览">
    <div className="project-preview__label">作品卡片预览</div>
    <article className="exhibit-card project-preview__card"><ProjectCardBody project={{...form, teamName}} coverSrc={cover} /></article>
    {galleryOpen && <Link className="project-preview__guide" to="/gallery" target="_blank" rel="noopener noreferrer">查看作品展厅 ↗</Link>}

  </aside>
}

function CoverChoice({ file, selected, onChange }) {
 const [src, setSrc] = useState(null)
 useEffect(() => { let active=true,url;Promise.resolve(flow.fileBlob(file._id,file.name)).then(blob=>{if(active){url=URL.createObjectURL(blob);setSrc(url)}}).catch(()=>{});return()=>{active=false;if(url)URL.revokeObjectURL(url)} },[file._id,file.name])
 return <label className={`project-cover-choice${selected?' is-selected':''}`}><input type="radio" name="cover" data-field="cover" aria-label={file.name} checked={selected} onChange={onChange} />{src?<img src={src} alt="" />:<span className="project-cover-choice__placeholder">图片</span>}<span className="project-cover-choice__name">{file.name}</span><span className="project-cover-choice__check">{selected?'✓ 已选封面':'用作封面'}</span></label>
}

function GuideLink() {
  return PUBLIC_GUIDES_ENABLED && <Link className="btn btn--ghost btn--sm" to="/project/guide" target="_blank" rel="noopener noreferrer">作品提交指南 ↗</Link>
}
