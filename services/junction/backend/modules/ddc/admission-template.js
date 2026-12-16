const validCommunityUrl = require('../../../shared/community-url')
const { fail } = require('./http')
const group = require('./confirmed-group')
const fields = ['ddcAdmissionTitle', 'ddcAdmissionBody', 'ddcAdmissionGroupLink', 'ddcRejectionTitle', 'ddcRejectionBody', 'ddcWaitlistTitle', 'ddcWaitlistBody']
function defaults(event = {}) {
 return {
  ddcWaitlistTitle: event.ddcWaitlistTitle ?? '报名已进入候补名单',
  ddcWaitlistBody: event.ddcWaitlistBody ?? '你好，{姓名}：\n\n感谢报名黑客松。你的报名已进入候补名单。如有空余名额，我们会通过平台通知你。\n\n黑客松组委会',
  ddcRejectionTitle: event.ddcRejectionTitle ?? 'Hackathon Platform｜报名结果通知',
  ddcRejectionBody: event.ddcRejectionBody ?? '你好，{姓名}：\n\n感谢报名黑客松。很遗憾，你的报名本轮未通过审核。感谢你的投入，期待下次再见。\n\n黑客松组委会',
  ddcAdmissionTitle: event.ddcAdmissionTitle ?? '报名已录取，请确认参赛',
  ddcAdmissionBody: event.ddcAdmissionBody ?? require('./admission-notice')('{姓名}').replace(group.link, '{入群链接}'),
  ddcAdmissionGroupLink: event.ddcAdmissionGroupLink ?? group.link,
 }
}
function validate(key, value) {
 if (typeof value !== 'string' || !value.trim()) fail(400, '通知内容不能为空')
 value = value.trim()
 const limit = { ddcWaitlistTitle: 100, ddcWaitlistBody: 800, ddcRejectionTitle: 100, ddcRejectionBody: 800, ddcAdmissionTitle: 100, ddcAdmissionBody: 800, ddcAdmissionGroupLink: 300 }[key]
 if (!limit || value.length > limit) fail(400, '通知内容超出长度限制')
 if (['ddcRejectionBody', 'ddcWaitlistBody'].includes(key) && value.replaceAll('{姓名}', '选'.repeat(100)).length > 1000) fail(400, '替换姓名后通知超过 1000 字，请缩短正文')
 if (key === 'ddcAdmissionGroupLink') {
  if (!validCommunityUrl(value)) fail(400, '请填写公开的 HTTPS 入群链接')
 }
 return value
}
function render(event, name) {
 const t = defaults(event)
 return t.ddcAdmissionBody.replaceAll('{姓名}', () => String(name || '选手').slice(0, 100)).replaceAll('{入群链接}', () => t.ddcAdmissionGroupLink)
}
module.exports = { fields, defaults, validate, render }
