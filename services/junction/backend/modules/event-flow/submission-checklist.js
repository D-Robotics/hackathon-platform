// Participant preflight and project.submit use the same rules on saved material.
// GitHub reachability is checked separately by the submission service.
const attachmentLimits = { count: 8, imageMiB: 5, pdfMiB: 10, zipMiB: 50 }
const githubSource = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/(tree|blob)\/\S+)?(?<!\.git)$/
const evidence = { priorWork: '赛前基础', onsiteWork: '现场新增量', rdkPlan: '开发工具使用情况', aiNativePlan: 'AI 开发证据' }

function validVideo(value) {
    if (typeof value !== 'string' || !/^https?:\/\/[^/?#@]/i.test(value) || /[\s\\]/.test(value)) return false
    try {
        const url = new URL(value)
        return !url.username && !url.password && ['http:', 'https:'].includes(url.protocol)
    } catch {
        return false
    }
}

function materialIssues(project, attachments) {
    const issues = []
    const add = (label, message, code) => issues.push({ label, message, code })
    if (!project.summary?.trim()) add('作品简介', '请填写作品简介（200 字内，用于平台和社区展示）')
    else if (project.summary.length > 200) add('精简作品简介至 200 字', '作品简介不能超过 200 字，请精简后提交', 'PROJECT_SUMMARY_TOO_LONG')
    if (!project.platforms?.length) add('开发平台', '请选择作品使用的开发平台')
    if (!project.ddcCaseConsent) add('同意《团队作品展示与宣传授权协议》', '请先阅读并勾选同意《团队作品展示与宣传授权协议》')
    if (!githubSource.test(project.source || '')) add('公开的 GitHub 仓库地址', '请填写公开的 GitHub 仓库地址（仓库根、目录或 Markdown 正文链接）')
    if (!validVideo(project.video)) add('演示视频链接', '请填写有效的演示视频链接')
    if (!project.coverFileId) add('选择作品封面', '请从已上传的图片附件中选择一张作品封面')
    else if (!attachments.some(f => String(f._id) === String(project.coverFileId).toLowerCase() && /\.(png|jpe?g|webp)$/i.test(f.name))) {
        add('重新选择有效的图片封面', '作品封面须是已上传的 PNG/JPEG/WebP 图片附件')
    }
    const evidenceMessage = '请补齐技术标签及四项开发证据'
    if (!project.technologies?.length) add('技术标签', evidenceMessage)
    for (const [field, label] of Object.entries(evidence)) {
        if (!project.ddcEvidence?.[field]) add(label, evidenceMessage)
    }
    if (!attachments.length) add('上传作品附件', '请至少上传一个作品附件')
    return issues
}

function editingBlock(context, project) {
    if (context.submissionClosed) return '初评已锁定，作品提交和修改已关闭'
    const now = Date.now()
    const { published, submissionsStartTime, submissionsEndTime } = context.event
    const start = +new Date(submissionsStartTime), end = +new Date(submissionsEndTime)
    if (!published) return '活动尚未发布'
    if (submissionsStartTime == null || submissionsEndTime == null || !Number.isFinite(start) || !Number.isFinite(end)) return '作品提交时间尚未公布'
    if (now < start) return '作品提交期尚未开始'
    if (now >= end) return '作品提交期已结束'
    if (project?.ddcJudgingLocked) return '作品已进入评审，不能修改'
    return null
}
module.exports = { attachmentLimits, githubSource, validVideo, materialIssues, editingBlock }
