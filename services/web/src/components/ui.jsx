import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { KeyboardDismiss } from './MobileViewport'
import { useBlocker } from 'react-router'
import { statusBadge } from '../lib/application'

// Thin wrappers over design/platform.css classes; markup follows design/index.html.

export function Badge({ status, stage, roleTransfer, rejectionMode }) {
  const { tone, label } = statusBadge(status, stage, roleTransfer, rejectionMode)
  return <span className={`badge badge--${tone}`}>{label}</span>
}

const ICONS = { info: 'i', ok: '✓', warn: '!', danger: '!' }
export function Alert({ tone = 'info', title, children, action }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' || tone === 'warn' ? 'alert' : 'status'}>
      <span className="alert__icon" aria-hidden="true">{ICONS[tone]}</span>
      <div className="alert__content">
        {title && <b>{title}</b>}
        {children && <p>{children}</p>}
        {action && <div className="alert__action">{action}</div>}
      </div>
    </div>
  )
}

// hintAbove moves the hint between label and control and keeps it readable beside an
// error. Default (hint below the control, hidden while an error shows) is unchanged
// for every other form; only the registration editor opts in.
export function Field({ label, required, hint, hintAbove, error, count, max, children, className = '' }) {
  return (
    <label className={`field ${error ? 'field--invalid' : ''} ${className}`}>
      {label && <span className="field__label"><span>{label}</span>{required && <span className="req">*</span>}</span>}
      {hintAbove && hint && <span className="field__hint">{hint}</span>}
      {children}
      {!hintAbove && hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error">{error}</span>}
      {max && <span className="field__count">{`${count} / ${max}`}</span>}
    </label>
  )
}

export function Loading({ children = '加载中…' }) {
  return <div className="loading" role="status">{children}</div>
}

export function Empty({ mark = '—', title, children }) {
  return (
    <div className="empty">
      <span className="empty__mark" aria-hidden="true">{mark}</span>
      {title && <b>{title}</b>}
      {children && <p>{children}</p>}
    </div>
  )
}

// Destructive or irreversible actions are confirmed in a modal <dialog>.
export function ConfirmDialog({ open, title, children, confirmLabel = '确认', cancelLabel = '取消', tone = 'primary', busy, onConfirm, onCancel, onDismiss = onCancel, confirmDisabled }) {
  const ref = useRef(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal ? d.showModal() : d.setAttribute('open', '')
    if (!open && d.open) d.close ? d.close() : d.removeAttribute('open')
  }, [open])
  useEffect(() => {
    if (!open) return
    const body = document.body, before = body.style.overflow
    body.style.overflow = 'hidden'
    return () => { body.style.overflow = before }
  }, [open])
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={e => { e.preventDefault(); if (!busy) onDismiss() }}>
      {open && <>
        <div className="dialog__heading"><h3 id={titleId}>{title}</h3><KeyboardDismiss /><button type="button" className="dialog__close" aria-label="关闭弹窗" disabled={busy} onClick={onDismiss}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
        <div className="dialog__body">{children}</div>
        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={`btn btn--${tone}`} onClick={onConfirm} disabled={busy || confirmDisabled}>{busy ? '处理中…' : confirmLabel}</button>
        </div>
      </>}
    </dialog>
  )
}

const ToastContext = createContext(() => {})
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const timer = useRef()
  const show = useCallback(text => {
    clearTimeout(timer.current)
    setToast({ text, id: Date.now() })
    timer.current = setTimeout(() => setToast(null), 3200)
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" aria-live="polite">
        {toast && <span key={toast.id} className="toast"><i>✓</i>{toast.text}</span>}
      </div>
    </ToastContext.Provider>
  )
}
export const useToast = () => useContext(ToastContext)

// Runs one user action at a time: tracks busy/error, shows a toast on success and
// lets the page refresh afterwards. Returns true when the action succeeded.
export function useAction(after) {
  const toast = useToast()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const run = useCallback(async (name, fn, done) => {
    setBusy(name); setError(null)
    try {
      const result = await fn()
      if (done) toast(done)
      await after?.(result)
      return true
    } catch (e) {
      setError(e)
      // State moved on elsewhere: refresh so the next attempt starts from current data.
      if (['VERSION_CONFLICT', 'STATE_CONFLICT'].includes(e.code)) await after?.()
      return false
    } finally {
      setBusy(null)
    }
  }, [after, toast])
  return { busy, error, setError, run }
}

// A plain modal for content that is not a yes/no confirmation (codes, camera).
// While any modal is open the page behind it does not scroll, so the wheel moves only the modal.
export function useScrollLock() {
  useEffect(() => {
    const body = document.body, before = { overflow: body.style.overflow, paddingRight: body.style.paddingRight }
    const gap = window.innerWidth - document.documentElement.clientWidth
    body.style.overflow = 'hidden'
    if (gap > 0) body.style.paddingRight = `${gap}px`
    return () => { body.style.overflow = before.overflow; body.style.paddingRight = before.paddingRight }
  }, [])
}

// footer, when given, replaces the default actions + 关闭 row entirely.
export function Modal({ title, onClose, children, actions, footer, wide, className = '', dirty = false, busy = false, onSave, saveDisabled = false }) {
  const titleId = useId(), ref = useRef(null), trigger = useRef(document.activeElement)
  const [leaving, setLeaving] = useState(false)
  useScrollLock()
  useLayoutEffect(() => {
    const d = ref.current, previous = trigger.current
    if (d.showModal) d.showModal()
    else d.setAttribute('open', '')
    const auto = d.querySelector('[autofocus]:not([disabled])')
    const first = auto || (wide ? d : (d.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])') || d.querySelector('button:not([disabled]), [href]')))
    ;(first || d).focus({ preventScroll: true })
    const body = d.querySelector('.dialog__body')
    if (body) body.scrollTop = 0
    return () => {
      if (d.close) d.close()
      // A nested confirmation may still make the opener inert until React removes both dialogs.
      queueMicrotask(() => { if (!d.isConnected && previous?.isConnected) previous.focus() })
    }
  }, [])
  const close = () => { if (!busy) { if (dirty) setLeaving(true); else onClose() } }
  const trap = e => {
    if (e.key !== 'Tab') return
    const nodes = [...ref.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')].filter(el => !el.disabled && el.tabIndex >= 0 && !el.closest('[hidden]'))
    const first = nodes[0], last = nodes.at(-1)
    if (!first) { e.preventDefault(); ref.current.focus() }
    else if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  return <>
    <dialog ref={ref} tabIndex={-1} className={`dialog dialog--modal${wide ? ' dialog--wide' : ''}${className ? ` ${className}` : ''}`} aria-modal="true" aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); close() }} onKeyDown={trap}
      onClick={e => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close() } }}>
      <div className="dialog__heading"><h3 id={titleId}>{title}</h3><KeyboardDismiss /><button type="button" className="dialog__close" aria-label="关闭弹窗" disabled={busy} onClick={close}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
      <div className="dialog__body">{children}</div>
      <div className="dialog__actions">{footer !== undefined ? (typeof footer === 'function' ? footer(close) : footer) : <><button type="button" className="btn btn--ghost" disabled={busy} onClick={close}>{actions ? '取消' : '关闭'}</button>{actions}</>}</div>
    </dialog>
    <ConfirmDialog open={leaving} title="修改尚未保存" busy={busy} confirmLabel={onSave ? '保存并继续' : '放弃修改'} cancelLabel={onSave ? '放弃修改' : '继续编辑'} confirmDisabled={!!onSave && saveDisabled}
      onDismiss={() => setLeaving(false)} onCancel={() => { setLeaving(false); if (onSave) onClose() }}
      onConfirm={async () => { const saved = !onSave || await onSave(); setLeaving(false); if (saved) onClose() }} />
  </>
}

// Why an action is unavailable is not printed on the page: it shows on hover and is read out with the button.
export function ActionButton({ reason, hideReason = false, children, ...props }) {
  const id = useId()
  return <span className="disabled-action" title={reason || undefined}><button type="button" {...props} disabled={!!reason || props.disabled} aria-describedby={reason ? id : undefined}>{children}</button>{reason && <span id={id} className="sr-only">{reason}</span>}</span>
}

// Asks before leaving a page with unsaved edits: in-app navigation through useBlocker (needs the
// data router), closing or reloading the tab through beforeunload. onSave resolves true once saved.
// `bypass` (a ref) lets one deliberate move through without asking, e.g. advancing after a submit.
export function LeaveGuard({ dirty, onSave, saveDisabled = false, title = '修改尚未保存', confirmLabel = '保存并继续', cancelLabel = '放弃修改', bypass, children }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !bypass?.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const save = async () => { setBusy(true); try { if (await onSave()) blocker.proceed() } finally { setBusy(false) } }
  return (
    <ConfirmDialog open={blocker.state === 'blocked'} title={title} confirmLabel={confirmLabel} cancelLabel={cancelLabel} busy={busy} confirmDisabled={saveDisabled}
      onConfirm={save} onCancel={() => blocker.proceed()} onDismiss={() => blocker.reset()}>
      {children}
    </ConfirmDialog>
  )
}
