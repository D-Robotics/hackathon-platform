import * as ddc from './ddc'
import { useEffect, useRef, useState } from 'react'

export function reviewDefaults(decision, name, rejectionMode = 'return') {
  const recipient = typeof name === 'string' && name.trim() ? name.trim() : '选手'
  const greeting = `你好，${recipient}：\n\n`
  const reason = {
    waitlist: '列入候补，等待后续审核安排。',
    reopen: '重新评估该选手的报名资料。',
    cancel: '将该选手标记为放弃参赛。',
    restore: '恢复该账号的原报名及参赛状态。',
  }[decision] || ''
  const body = decision === 'accepted' ? '恭喜你通过报名审核！请在“我的报名”中确认参赛，并留意后续通知。'
    : decision === 'waitlist' ? '感谢报名黑客松。你的报名已列入候补名单，有名额时我们会通知你。'
    : decision === 'rejected' ? rejectionMode === 'final'
      ? '感谢报名黑客松。很遗憾，本次报名未通过审核。感谢你的关注和参与。'
      : '感谢报名黑客松。请再补充一下你的项目经历和参赛想法，修改后可重新提交审核。'
    : ''
  return { reason, publicMessage: body ? greeting + body : '', rejectionMode: decision === 'rejected' ? rejectionMode : '' }
}

// Each rejection option keeps its own edited notice while the dialog is open.
export function useReviewDraft(decision, name) {
  const target = useRef({ decision, name })
  const notices = useRef({})
  const savedTemplate = useRef(null)
  const edited = useRef(false)
  const [templateLoading, setTemplateLoading] = useState(false)
  const [templateError, setTemplateError] = useState(null)
  const [request, setRequest] = useState({ decision, name })
  const [draft, setDraft] = useState(() => reviewDefaults(decision, name))
  const resetDraft = (decision, name) => {
    target.current = { decision, name }; notices.current = {}; savedTemplate.current = null; edited.current = false; setRequest({ decision, name }); setTemplateLoading(['accepted', 'rejected', 'waitlist'].includes(decision)); setTemplateError(null)
    setDraft(reviewDefaults(decision, name))
  }
  const setReason = reason => setDraft(d => ({ ...d, reason }))
  const setPublicMessage = publicMessage => { edited.current = true; setDraft(d => ({ ...d, publicMessage })) }
  const setRejectionMode = rejectionMode => setDraft(d => {
    notices.current[d.rejectionMode] = d.publicMessage
    const { decision, name } = target.current
    edited.current = Object.hasOwn(notices.current, rejectionMode)
    const configured = rejectionMode === 'final' && savedTemplate.current?.ddcRejectionBody ? savedTemplate.current.ddcRejectionBody.replaceAll('{姓名}', () => name || '选手') : null
    return { ...d, rejectionMode, publicMessage: notices.current[rejectionMode] ?? configured ?? reviewDefaults(decision, name, rejectionMode).publicMessage }
  })
  useEffect(() => {
    if (!['accepted', 'rejected', 'waitlist'].includes(request.decision)) { setTemplateLoading(false); return }
    let active = true; setTemplateLoading(true); setTemplateError(null)
    Promise.resolve().then(() => ddc.settings()).then(s => {
      if (!active) return
      savedTemplate.current = s
      if (request.decision === 'waitlist' && s?.ddcWaitlistBody && !edited.current) setDraft(d => ({ ...d, publicMessage: s.ddcWaitlistBody.replaceAll('{姓名}', () => request.name || '选手') }))
      if (request.decision === 'rejected' && s?.ddcRejectionBody && !edited.current) setDraft(d => d.rejectionMode === 'final' ? { ...d, publicMessage: s.ddcRejectionBody.replaceAll('{姓名}', () => request.name || '选手') } : d)
      if (request.decision === 'accepted' && s?.ddcAdmissionBody && !edited.current) setDraft(d => ({ ...d, publicMessage: s.ddcAdmissionBody.replaceAll('{姓名}', () => request.name || '选手').replaceAll('{入群链接}', () => s.ddcAdmissionGroupLink || '') }))
    }, e => { if (active) setTemplateError(e) }).finally(() => { if (active) setTemplateLoading(false) })
    return () => { active = false }
  }, [request])
  return { templateLoading, templateError, ...draft, setReason, setPublicMessage, setRejectionMode, resetDraft }
}
