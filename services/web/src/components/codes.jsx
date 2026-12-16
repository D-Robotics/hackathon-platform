import { useEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { errorMessage } from '../lib/api'
import { usePersonalCode } from '../lib/usePersonalCode'
import { canUsePersonalCode } from '../lib/permissions'
import { Alert, Field, Loading, Modal } from './ui'
import { useSession } from '../session'

// Personal code (DDC:U:…) and device codes (DDC:A:…) as QR, plus an input that accepts
// scanner guns (they type the code and Enter) and, where the browser has BarcodeDetector,
// the camera. Cameras need HTTPS or localhost.

export function QrCode({ text, label, className = 'qr' }) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  // The SVG only contains the generated modules; `text` is not embedded as markup.
  return <div className={className} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }) }} />
}

// The single global entry: the topbar button opens the V12 identity modal
// (caption, name, rotating QR and the four on-site uses). The credential itself
// is never rendered as text — it rotates every two minutes.
export function PersonalCodeButton({ className = 'btn btn--ghost btn--sm', children }) {
  const [open, setOpen] = useState(false)
  const session = useSession()
  const name = session?.me?.name || ''
  // Eligibility gate shared with the homepage nav and the backend; hooks above keep their order.
  if (!canUsePersonalCode(session?.access)) return null
  return <>
    <button type="button" className={className} onClick={() => setOpen(true)}>{children || '我的个人码'}</button>
    {open && (
      <Modal className="dialog--identity" title="我的个人码" onClose={() => setOpen(false)}>
        <IdentityCodeDisplay name={name} />
      </Modal>
    )}
  </>
}

// Decorative stroke icons for the four on-site uses; the text carries the meaning.
function UseIcon({ children }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

const PASS_USES = [
  { label: '现场签到', icon: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4v1.5H9z" /><path d="m9 14 2.2 2.2 4-4.4" /></> },
  { label: '设备领取', icon: <><path d="M12 3v9" /><path d="m8 8 4 4 4-4" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></> },
  { label: '设备归还', icon: <><path d="M12 13V4" /><path d="m8 8 4-4 4 4" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></> },
  { label: '入场核验', icon: <><path d="M4 8V6a2 2 0 0 1 2-2h2" /><path d="M16 4h2a2 2 0 0 1 2 2v2" /><path d="M20 16v2a2 2 0 0 1-2 2h-2" /><path d="M8 20H6a2 2 0 0 1-2-2v-2" /><path d="m9 12 2 2 4-4" /></> },
]

function IdentityCodeDisplay({ name }) {
  const { code, remaining, error } = usePersonalCode()
  return <>
    {error && <Alert tone="danger">个人码刷新失败，正在自动重试。{errorMessage(error)}</Alert>}

    <h4 className="pass-name">{name || '选手'}</h4>
    {!code && !error && <Loading />}
    {code && <QrCode className="qr qr-large" text={code} label="个人码二维码" />}
    {/* Remaining lifetime sits directly under the QR, above the uses strip, so it
        stays visible; only a live code gets a countdown, never loading/expired. */}
    {code
      ? <div className="pass-expiry">
          <p className="pass-expiry__time">
            <span>剩余有效时间</span><b>{remaining}</b><span>秒</span>
            <span className="pass-expiry__auto">自动刷新</span>
          </p>
          <progress className="pass-expiry__bar" value={remaining} max={120} aria-label="个人码剩余有效时间" />
        </div>
      : <p className="muted small pass-note">{error ? '个人码即将自动重试…' : '正在获取有效个人码…'}</p>}
    <ul className="pass-use-list">
      {PASS_USES.map(use => <li key={use.label}><UseIcon>{use.icon}</UseIcon><span>{use.label}</span></li>)}
    </ul>
  </>
}

export function PersonalCodeDisplay({ loadCode, label = '个人码二维码' }) {
  const { code, remaining, error } = usePersonalCode(loadCode)
  return <>
    {error && <Alert tone="danger">个人码刷新失败，正在自动重试。{errorMessage(error)}</Alert>}
    {!code && !error && <Loading />}
    {code && <QrCode text={code} label={label} />}
    <p className="muted small personal-code-status">{code ? `${remaining} 秒后刷新` : '正在获取有效个人码…'}</p>
  </>
}

// The personal code shown inline, for confirmed participants on their status page.
export function PersonalCodeCard({ title, children }) {
  const { code, remaining, error } = usePersonalCode()
  return (
    <section className="card code-card" aria-labelledby="code-title">
      {code ? <QrCode text={code} label="个人码二维码" /> : <div className="qr qr--placeholder">{!error && <Loading />}</div>}
      <div className="stack-sm">
        <h2 id="code-title" className="card__title">{title}</h2>
        {children && <p className="muted small">{children}</p>}
        {error && <Alert tone="danger">个人码刷新失败，正在自动重试。{errorMessage(error)}</Alert>}
        <p className="muted small personal-code-status">{code ? `${remaining} 秒后刷新` : '正在获取有效个人码…'}</p>
      </div>
    </section>
  )
}

export const cameraSupported = () =>
  typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext

export const isMobileTouch = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse) and (max-width: 760px)')?.matches

async function createScannerDetector(acceptBarcode) {
  const formats = acceptBarcode ? ['qr_code', 'code_128'] : ['qr_code']
  if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
    try {
      if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
        const supported = await window.BarcodeDetector.getSupportedFormats()
        if (Array.isArray(supported) && formats.every(f => supported.includes(f))) {
          return new window.BarcodeDetector({ formats })
        }
      } else {
        return new window.BarcodeDetector({ formats })
      }
    } catch {
      // Fall back to pure-JS QR + Code128 decoder
    }
  }
  const { createFallbackDetector } = await import('../lib/barcode-fallback')
  return createFallbackDetector({ acceptBarcode })
}

async function openRearCamera() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    })
  } catch {
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
  }
}

function vibrateScan() {
  try { navigator.vibrate?.(35) } catch { /* ignore unsupported haptics */ }
}

const DUPLICATE_COOLDOWN_MS = 2800

// Without a visible label, ariaLabel names the input for screen readers.
// `primary` makes 摄像头 the page's main action, where scanning is the whole job (现场签到).
export function CodeInput({
  label,
  ariaLabel,
  inputRef,
  value,
  onChange,
  onEnter,
  onContinuousScan,
  continuousLabel,
  scannerTitle,
  hint,
  placeholder = '扫码或输入编码',
  autoFocus,
  disabled,
  primary = false,
  acceptBarcode = false,
}) {
  const [camera, setCamera] = useState(false)
  const effectiveAutoFocus = autoFocus && !isMobileTouch()
  return (
    <Field label={label} hint={hint}>
      <div className="inline-add inline-add--wide">
        <input ref={inputRef} className="input mono" aria-label={label ? undefined : ariaLabel} value={value} placeholder={placeholder} autoFocus={effectiveAutoFocus} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} disabled={disabled}
          onChange={e => onChange(e.target.value.trim())} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); onEnter?.(value) } }} />
        {cameraSupported() && <button type="button" className={`btn ${primary ? 'btn--primary' : 'btn--ghost'} btn--sm`} disabled={disabled} onClick={() => setCamera(true)}>摄像头</button>}
      </div>
      {camera && (
        <CameraScanner
          acceptBarcode={acceptBarcode}
          scannerTitle={scannerTitle}
          onContinuousScan={onContinuousScan}
          continuousLabel={continuousLabel}
          onClose={() => setCamera(false)}
          onCode={code => { setCamera(false); onChange(code); onEnter?.(code) }}
        />
      )}
    </Field>
  )
}

function CameraScanner({ onCode, onContinuousScan, continuousLabel, scannerTitle, onClose, acceptBarcode }) {
  const video = useRef(null)
  const found = useRef(onCode)
  const continuousHandler = useRef(onContinuousScan)
  found.current = onCode
  continuousHandler.current = onContinuousScan

  const canContinuous = typeof onContinuousScan === 'function'
  const [continuous, setContinuous] = useState(canContinuous)
  const continuousRef = useRef(continuous)
  continuousRef.current = continuous

  const [error, setError] = useState(null)
  const [scanBusy, setScanBusy] = useState(false)
  const [scanCount, setScanCount] = useState(0)
  const [feedback, setFeedback] = useState(null)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const trackRef = useRef(null)

  useEffect(() => {
    let stream, timer, stopped = false
    const recentHits = new Map()
    let processing = false

    Promise.all([createScannerDetector(acceptBarcode), openRearCamera()]).then(([detector, s]) => {
      if (stopped) { s.getTracks().forEach(t => t.stop()); return }
      stream = s
      const track = s.getVideoTracks?.()[0] || null
      trackRef.current = track
      try {
        if (track?.getCapabilities?.()?.torch) setTorchSupported(true)
      } catch { /* capabilities unsupported */ }

      if (video.current) {
        video.current.srcObject = s
        const p = video.current.play?.()
        if (p?.catch) p.catch(() => {})
      }

      const tick = async () => {
        if (stopped) return
        if (!processing && video.current) {
          try {
            const hits = await detector.detect(video.current)
            const raw = hits?.[0]?.rawValue?.trim()
            if (raw) {
              if (!continuousRef.current || !continuousHandler.current) {
                vibrateScan()
                found.current(raw)
                return
              }
              const now = Date.now()
              const lastAt = recentHits.get(raw) || 0
              if (now - lastAt >= DUPLICATE_COOLDOWN_MS) {
                recentHits.set(raw, now)
                processing = true
                setScanBusy(true)
                vibrateScan()
                try {
                  const res = await continuousHandler.current(raw)
                  if (!stopped) {
                    setScanCount(n => n + 1)
                    if (res) setFeedback(res)
                    if (res?.tone === 'danger') recentHits.set(raw, Date.now() - Math.floor(DUPLICATE_COOLDOWN_MS / 2))
                  }
                } catch (e) {
                  if (!stopped) setFeedback({ tone: 'danger', title: '识别处理失败', text: errorMessage(e) })
                } finally {
                  processing = false
                  if (!stopped) setScanBusy(false)
                }
              }
            }
          } catch { /* frame not ready yet */ }
        }
        if (!stopped) timer = setTimeout(tick, 180)
      }
      tick()
    }, () => {
      if (!stopped) setError('无法打开摄像头，请允许浏览器的相机权限，或改用扫码枪 / 手动操作。')
    })

    return () => {
      stopped = true
      clearTimeout(timer)
      trackRef.current = null
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [acceptBarcode])

  const toggleTorch = async () => {
    const track = trackRef.current
    if (!track?.applyConstraints) return
    const next = !torchOn
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] })
      setTorchOn(next)
    } catch { /* ignore if device rejects torch toggle */ }
  }

  const title = scannerTitle || (acceptBarcode ? '对准设备条形码或二维码' : '对准二维码')
  const customFooter = !error && canContinuous && continuous
    ? close => (
      <div className="scanner-foot">
        <span className="muted small">本次已连扫 <b className="num">{scanCount}</b> 项</span>
        <button type="button" className="btn btn--primary" onClick={close}>
          {scanCount > 0 ? `完成（已扫 ${scanCount}）` : '关闭相机'}
        </button>
      </div>
    )
    : undefined

  return (
    <Modal className="dialog--scanner" title={title} onClose={onClose} footer={customFooter}>
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div className="scanner-shell">
          <div className="scanner-stage">
            <video ref={video} className="scanner" muted playsInline autoPlay />
            <div className={`scanner-reticle${acceptBarcode ? ' scanner-reticle--barcode' : ''}`} aria-hidden="true">
              <span className="scanner-reticle__hint">
                {scanBusy ? '正在识别处理…' : acceptBarcode ? '将设备标签条形码横向放入框内（兼容二维码）' : '将选手实时个人码放入框内'}
              </span>
            </div>
            {(canContinuous || torchSupported) && (
              <div className="scanner-hud">
                {canContinuous && (
                  <button
                    type="button"
                    className={`scanner-pill${continuous ? ' is-active' : ''}`}
                    aria-pressed={continuous}
                    onClick={() => setContinuous(v => !v)}
                  >
                    {continuous ? '连续扫码：开' : '单次扫码'}
                  </button>
                )}
                {torchSupported && (
                  <button
                    type="button"
                    className={`scanner-pill${torchOn ? ' is-active' : ''}`}
                    aria-pressed={torchOn}
                    onClick={toggleTorch}
                  >
                    {torchOn ? '关补光灯' : '补光灯'}
                  </button>
                )}
              </div>
            )}
          </div>
          {canContinuous && continuous && (
            <p className="muted small scanner-guide">
              {continuousLabel || '识别成功后无需关闭相机，可直接对准下一个码继续扫。'}
            </p>
          )}
          {feedback && (
            <div role="status" aria-live="polite">
              <Alert tone={feedback.tone || 'ok'} title={feedback.title}>{feedback.text}</Alert>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
