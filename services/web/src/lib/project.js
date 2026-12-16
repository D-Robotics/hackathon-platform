// Project form fields and the checks the API applies (backend modules/event-flow/projects.js).

export const TRACKS = ['具身智能', '端侧 AI', '智能硬件', '创意交互']
export const PLATFORMS = ['Hardware / Embedded', 'Robotics', 'Edge AI', 'Web / Cloud', '其他']
export const LIMITS = { name: 100, punchline: 220, summary: 200, description: 12000, source: 1200, demo: 1200, video: 1200, priorWork: 2000, onsiteWork: 2000, rdkPlan: 2000, aiNativePlan: 2000 }
export const EVIDENCE = ['priorWork', 'onsiteWork', 'rdkPlan', 'aiNativePlan']
// Required by project.submit (name and track are required for every save).
export const REQUIRED_ON_SUBMIT = ['source', 'video', 'name', 'track', 'summary', 'technologies', 'priorWork', 'onsiteWork', 'rdkPlan', 'aiNativePlan']
export const GITHUB_SOURCE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/(tree|blob)\/\S+)?(?<!\.git)$/
export const MAX_TECH = 15
export const MAX_FILES = 8
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const FILE_TYPES = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'zip']
export const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'webp']
export const MAX_TEAM = 4

export const LABELS = {
  name: '作品名称', punchline: '一句话简介', summary: '作品简介', track: '项目分类', platforms: '开发平台', technologies: '技术标签', description: '补充说明（选填）',
  source: '代码仓库', demo: '演示链接', video: '演示视频链接', sourcePublic: '公开代码链接', cover: '作品封面', consent: '作品展示与宣传授权',
  priorWork: '赛前基础', onsiteWork: '现场新增量', rdkPlan: '开发工具使用情况', aiNativePlan: 'AI native 证据',
}

// The editable part of a project, in the shape project.save accepts.
export function formFrom(p) {
  const form = {}
  for (const k of ['name', 'punchline', 'summary', 'description', 'source', 'demo', 'video']) form[k] = p?.[k] || ''
  form.summary = p?.summary || p?.punchline || ''
  for (const k of EVIDENCE) form[k] = p?.ddcEvidence?.[k] || ''
  form.track = TRACKS.includes(p?.track) ? p.track : ''
  form.platforms = Array.isArray(p?.platforms) ? p.platforms.filter(x => PLATFORMS.includes(x)) : []
  form.technologies = Array.isArray(p?.technologies) ? p.technologies : []
  form.sourcePublic = true
  form.coverFileId = typeof p?.coverFileId === 'string' ? p.coverFileId : ''
  form.caseConsent = p?.ddcCaseConsent === true
  return form
}

function validVideo(value) {
  if (typeof value !== 'string' || !/^https?:\/\/[^/?#@]/i.test(value) || /[\s\\]/.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && ['http:', 'https:'].includes(url.protocol)
  } catch {
    return false
  }
}

export function sharedVideo(text) {
  const links = text.match(/https?:\/\/[^\s<>"'，。！？、；（）【】]+/gi) || []
  return links.find(validVideo)
}

const validLink = value => {
  try {
    const u = new URL(value)
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
  } catch {
    return false
  }
}

// What project.save rejects: these block saving a draft.
export function saveErrors(form, original) {
  const errors = {}
  for (const [k, max] of Object.entries(LIMITS)) {
    const value = form[k] || ''
    const unchangedLegacy = k === 'summary' && value === original?.summary && value.length <= 500
    if (value.length > max && !unchangedLegacy) errors[k] = `不能超过 ${max} 字`
  }
  if (!form.name.trim()) errors.name = '请填写作品名称'
  if (!form.track) errors.track = '请选择项目分类'
  if (!Array.isArray(form.platforms) || form.platforms.some(x => !PLATFORMS.includes(x))) errors.platforms = '开发平台选择无效'
  for (const k of ['source', 'demo', 'video']) if (form[k].trim() && !validLink(form[k].trim())) errors[k] = '请填写 http:// 或 https:// 开头的链接'
  if (original?.ddcPublicationStatus === 'published' && validVideo(original.video) && !validVideo(form.video.trim())) errors.video = '已提交作品须保留有效的演示视频链接'
  if (form.technologies.length > MAX_TECH) errors.technologies = `最多 ${MAX_TECH} 个标签`
  return errors
}

// What project.submit additionally requires (the saved version must already have these).
export function submitErrors(form, files) {
  const errors = saveErrors(form)
  if (!form.summary.trim()) errors.summary = '请填写作品简介（200 字内，用于平台和社区展示）'
  if (!form.platforms.length) errors.platforms = '请选择作品使用的开发平台'
  if (!form.technologies.length) errors.technologies = '至少添加一个技术标签'
  for (const k of EVIDENCE) if (!form[k].trim()) errors[k] = `请填写${LABELS[k]}`
  if (!validVideo(form.video.trim())) errors.video = '请填写有效的演示视频链接'
  if (!form.source.trim()) errors.source = '提交社区案例要求公开的 GitHub 仓库地址'
  else if (!GITHUB_SOURCE.test(form.source.trim())) errors.source = '须为公开 GitHub 地址（github.com/用户/仓库，可带 /tree/ 或 /blob/ 路径）'
  const image = files.find(f => f._id === form.coverFileId)
  if (!image || !IMAGE_TYPES.includes((image.name.split('.').pop() || '').toLowerCase())) errors.cover = '请从已上传的 PNG/JPEG/WebP 附件中选择一张作品封面'
  if (!form.caseConsent) errors.consent = '请阅读并勾选同意《团队作品展示与宣传授权协议》'
  if (!files.length) errors.files = '请至少上传一个附件'
  return errors
}

// The page's own sections, in the order captains meet them. Completion is derived
// from the real submit rules only: optional links count too (an invalid URL blocks
// the section), and attachments need at least one file — not all eight.
export const SECTIONS = [
  { id: 'project-basic', num: '01', title: '基本信息', fields: ['name', 'track', 'platforms', 'summary', 'technologies', 'description'] },
  { id: 'project-evidence', num: '02', title: '开发证据', fields: [...EVIDENCE] },
  { id: 'project-files', num: '03', title: '链接、附件与授权', fields: ['source', 'demo', 'video', 'cover', 'files', 'consent'] },
]
export const sectionOfField = key => SECTIONS.find(s => s.fields.includes(key)) || SECTIONS[0]

// Per-section completion from the actual submit errors: missing field keys per section,
// so the page can scroll and focus the first gap instead of only counting.
export function sectionState(errors, fileCount) {
  return SECTIONS.map(section => {
    // Each key is judged by its own rule: field errors from the submit checks, and the
    // files key alone by the attachment count — the !fileCount never spills onto links.
    const missing = section.fields.filter(k => (k === 'files' ? !fileCount : !!errors[k]))
    return { ...section, total: section.fields.length, missing, done: !missing.length }
  })
}

export function fileProblem(file, activeCount) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (activeCount >= MAX_FILES) return `每个作品最多 ${MAX_FILES} 个附件`
  if (!FILE_TYPES.includes(ext)) return '仅支持 PDF、PNG、JPEG、WebP、ZIP 文件'
  if (!file.size) return '文件是空的'
  if (file.size > (ext === 'zip' ? 50 * 1024 * 1024 : IMAGE_TYPES.includes(ext) ? MAX_IMAGE_BYTES : MAX_FILE_BYTES)) return ext === 'zip' ? 'ZIP 不能超过 50 MiB' : IMAGE_TYPES.includes(ext) ? '图片不能超过 5 MiB' : 'PDF 不能超过 10 MiB'
  if (/[/\\\x00-\x1f]/.test(file.name) || file.name.length > 150) return '文件名无效或过长'
  return null
}

export const formatSize = bytes => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

// Where the submission window stands, from /state.window (server time).
export function windowState(w, published = true) {
  if (!published) return { open: false, text: '活动尚未发布' }
  if (w?.closedForJudging) return { open: false, text: '初评已锁定，作品不能再提交或修改' }
  if (!w?.start || !w?.end) return { open: false, text: '作品提交期尚未公布' }
  const now = Date.parse(w.serverTime) || Date.now()
  if (now < Date.parse(w.start)) return { open: false, before: true, text: '作品提交期尚未开始' }
  if (now >= Date.parse(w.end)) return { open: false, text: '作品提交期已结束' }
  return { open: true, text: '作品提交期开放中' }
}
