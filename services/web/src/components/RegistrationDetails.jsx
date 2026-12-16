import { useEffect, useId, useRef } from 'react'
import { applicationLabel, consentKeys, LEGACY_LABELS, optionLabel, privacyConsentLabel, showsDetailField, STEPS } from '../lib/application'
import { formatDateTime } from '../lib/format'
import { Badge, useScrollLock } from './ui'

// Read-only look at the submitted application, as the V12 right-hand drawer.
// Version 2 answers show in the shared STEPS order; older records keep the V12 groups.
const LEGACY_GROUPS = [
  ['基本资料', ['ageGroup', 'name', 'org', 'email', 'phone', 'skills', 'attendance', 'team', 'link']],
  ['技能与经历', ['experience', 'priorWork']],
  ['开发计划', ['idea', 'onsiteWork', 'rdkPlan', 'aiNativePlan', 'hardwareNeeds']],
]
const groups = application => application.schemaVersion === 2
  ? [...STEPS.map(s => [s.title, s.fields.flatMap(k => k === 'privacyConsent' ? consentKeys(application) : showsDetailField(k, application) ? [k] : [])]),
     ['旧版报名内容', Object.keys(LEGACY_LABELS).filter(k => application[k])]].filter(([, fields]) => fields.length)
  : LEGACY_GROUPS

export default function RegistrationDetails({ application, onClose }) {
  const titleId = useId()
  const panel = useRef(null)
  useScrollLock()
  useEffect(() => {
    const previouslyFocused = document.activeElement
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    panel.current?.querySelector('button')?.focus()
    return () => { document.removeEventListener('keydown', onKey); previouslyFocused?.focus?.() }
  }, [onClose])

  const submitted = application.timeline?.find(h => h.action === 'submitted')
  const value = key => {
    const v = application[key]
    if (Array.isArray(v)) return v.join('、') || '未填写'
    if (typeof v === 'boolean') return v ? '已确认' : '未确认'
    if (v === null || v === undefined || v === '') return '未填写'
    return optionLabel(key, v)
  }
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <section className="drawer--side" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={panel}>
        <div className="drawer-head">
          <div>

            <h2 id={titleId} className="drawer-title">我的报名内容</h2>
          </div>
          <button type="button" className="btn btn--ghost square" aria-label="关闭报名详情" onClick={onClose}>×</button>
        </div>
        <div className="drawer-body">
          <div className="drawer-status-row">
            <Badge rejectionMode={application.rejectionMode} roleTransfer={application.roleTransfer} status={application.status} stage={application.stage} />
            {submitted && <span className="muted small">提交于 {formatDateTime(submitted.at)}</span>}
          </div>
          {application.privacyConsentAt && <p className="muted small">{privacyConsentLabel(application)}确认于 {formatDateTime(application.privacyConsentAt)}</p>}
          {groups(application).map(([title, fields]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl className="read-grid">
                {fields.map(key => <div className={key === 'attendanceReason' ? 'read-item read-item--wide' : 'read-item'} key={key}><dt>{applicationLabel(key, application)}</dt><dd>{value(key)}</dd></div>)}
              </dl>
            </section>
          ))}
        </div>
        <div className="drawer-foot">

          <button type="button" className="btn btn--sm" onClick={onClose}>关闭</button>
        </div>
      </section>
    </div>
  )
}
