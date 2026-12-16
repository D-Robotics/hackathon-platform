import { useEffect, useRef, useState } from 'react'
import { CodeInput, isMobileTouch } from '../../components/codes'
import { Page } from '../../components/Shell'
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { checkedInAt } from '../../lib/exports'
import { formatFull } from '../../lib/format'
import { Pager, SearchBox, useApplications, useCounts, useFilterParams } from './useApplications'

export const CHECKIN_REFRESH_MS = 30000

// On-site check-in, confirmed → checkedIn. Scanning the participant's live personal code checks
// them in at once; checking someone in from the list needs the on-site ID check instead.
export default function CheckIn() {
  const toast = useToast()
  const [params, update] = useFilterParams()
  // The list opens on 全部 (both statuses).
  const status = { confirmed: 'confirmed', checkedIn: 'checkedIn' }[params.get('status')] ?? ''
  const q = params.get('q') || ''
  const page = Number(params.get('page')) || 1
  const { data, error, loading, reload } = useApplications({ status, q, page }, 'checkin')
  // Totals ignore the search so the progress line always shows the whole event; the tabs follow it.
  const all = useCounts(ddc.checkInCounts, '', data), searched = useCounts(ddc.checkInCounts, q, q ? data : null)
  const byStatus = c => (c ? { confirmed: c.status.confirmed || 0, checkedIn: c.status.checkedIn || 0 } : {})
  const counts = byStatus(all), tabCounts = byStatus(q ? searched : all)
  const [code, setCode] = useState('')
  const [scanPending, setScanPending] = useState(0)
  const [scanResults, setScanResults] = useState([])
  const scanQueue = useRef([]), scanRunning = useRef(false), scanGeneration = useRef(0)
  useEffect(() => () => {
    scanGeneration.current++
    for (const item of scanQueue.current) item.resolve?.(null)
    scanQueue.current = []
  }, [])
  const [target, setTarget] = useState(null)
  const [verified, setVerified] = useState(false)
  // A check-in made by mistake goes back to 待签到, with a reason kept in the history.
  const [undoing, setUndoing] = useState(null)
  const [undoReason, setUndoReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const scanInput = useRef(null)
  // Several desks check people in at once: the list and totals follow every 30 seconds while
  // the page is visible, except while a dialog is open on a row.
  useEffect(() => {
    if (target || undoing) return
    const refresh = () => { if (!document.hidden) reload() }
    const timer = setInterval(refresh, CHECKIN_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [target, undoing, reload])
  // The scanner gun types into the focused field, so the next scan needs the scan box focused
  // on desktop; on mobile touch screens we avoid popping up the virtual keyboard.
  const refocus = () => { if (!isMobileTouch()) scanInput.current?.focus() }
  // A closing <dialog> hands focus back to the 签到 button that opened it. This effect runs after
  // the dialog's own close, so the scan box gets focus whether the check-in finished or was cancelled.
  const dialogWasOpen = useRef(false)
  useEffect(() => {
    if (target) dialogWasOpen.current = true
    else if (dialogWasOpen.current) { dialogWasOpen.current = false; refocus() }
  }, [target])

  async function checkIn() {
    setBusy(true); setActionError(null)
    try {
      await ddc.checkIn(target.id, target.version)
      toast(`${target.details?.name} 已签到`)
      setTarget(null)
    } catch (e) {
      setActionError(e); setTarget(null)
    } finally {
      setBusy(false)
      reload()
    }
  }

  async function undoCheckIn() {
    setBusy(true); setActionError(null)
    try {
      await ddc.undoCheckIn(undoing.id, undoing.version, undoReason.trim())
      toast(`已撤销 ${undoing.details?.name} 的签到`)
    } catch (e) { setActionError(e) } finally {
      setUndoing(null); setBusy(false); reload(); refocus()
    }
  }

  async function scan(value) {
    if (!value) return null
    // Scanner guns can finish the next badge before the first request returns.
    // Clear at Enter, then process the complete codes in their original order.
    setCode('')
    let resolveCurrent
    const promise = new Promise(r => { resolveCurrent = r })
    scanQueue.current.push({ value, resolve: resolveCurrent })
    setScanPending(n => n + 1)
    if (scanRunning.current) return promise
    scanRunning.current = true
    setScanResults([]); setActionError(null)
    const generation = scanGeneration.current
    try {
      while (scanQueue.current.length && generation === scanGeneration.current) {
        const next = scanQueue.current.shift()
        let entry = null
        try {
          const r = await ddc.scanCheckIn(next.value)
          if (generation !== scanGeneration.current) { next.resolve(null); return promise }
          entry = r.ok
            ? { tone: 'ok', title: `${r.name} 签到完成` }
            : { tone: 'warn', title: r.name, text: `已于 ${formatFull(r.checkedInAt)} 签到，无需重复签到。` }
          setScanResults(results => [...results, entry])
          if (r.ok) reload()
        } catch (e) {
          if (generation !== scanGeneration.current) { next.resolve(null); return promise }
          entry = { tone: 'danger', title: '无法签到', text: errorMessage(e) }
          setScanResults(results => [...results, entry])
        } finally {
          if (generation === scanGeneration.current) setScanPending(n => n - 1)
          next.resolve(entry)
        }
      }
    } finally { scanRunning.current = false }
    // The input keeps focus while scanning; a late reply must not steal focus
    // from a search field/dialog or erase the next code being typed.
    return promise
  }

  const rows = data?.applications || []
  const total = (counts.confirmed ?? 0) + (counts.checkedIn ?? 0)
  return (
    <Page wide>
      <div className="page-head">
        <div><h1 className="ui-h2">现场签到</h1></div>
        <div className="row">
          {counts.checkedIn !== undefined && <p className="checkin-progress"><b className="num">{counts.checkedIn}</b><span className="muted"> / {total} 已签到</span></p>}
        </div>
      </div>
      <section className="card stack-sm" aria-labelledby="scan-title">
        <h2 id="scan-title" className="card__title">扫码签到</h2>
        {/* The personal code rotates every two minutes and is only ever shown as a QR, so it is scanned, never typed. */}
        <CodeInput
          ariaLabel="扫描选手个人码"
          inputRef={scanInput}
          value={code}
          onChange={setCode}
          onEnter={scan}
          onContinuousScan={scan}
          continuousLabel="连扫签到已开启：显示绿色提示后无需关相机，直接扫下一位选手"
          scannerTitle="扫码签到（连续识别）"
          autoFocus
          placeholder="扫码枪扫描"
          primary
        />
        {scanPending > 0 && <p className="muted small" role="status">正在处理 {scanPending} 条扫码…</p>}
        {scanResults.map((result, i) => <Alert key={i} tone={result.tone} title={result.title}>{result.text}</Alert>)}
      </section>
      {actionError && <Alert tone="danger" title="签到没有完成">{['VERSION_CONFLICT', 'STATE_CONFLICT'].includes(actionError.code) ? '这位选手的报名状态刚刚变化，列表已刷新，请重新核对。' : errorMessage(actionError)}</Alert>}
      <div className="card card--flush">
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="签到状态">
            {[['', '', '全部'], ['confirmed', 'confirmed', '待签到'], ['checkedIn', 'checkedIn', '已签到']].map(([value, param, label]) => {
              const count = value ? tabCounts[value] : tabCounts.confirmed !== undefined && tabCounts.checkedIn !== undefined ? tabCounts.confirmed + tabCounts.checkedIn : undefined
              return <button key={label} type="button" role="tab" aria-selected={status === value} onClick={() => update({ status: param })}>{label}{count !== undefined && <em>{count}</em>}</button>
            })}
          </div>
          <span className="toolbar__spacer" />
          <SearchBox value={q} onChange={value => update({ q: value })} placeholder="搜索姓名、学校/单位、城市或手机号" />
        </div>
        {error && <div className="card-pad"><Alert tone="danger" title="无法加载名单" action={<button className="btn btn--ghost btn--sm" onClick={reload}>重试</button>}>{errorMessage(error)}</Alert></div>}
        {!data && loading && <Loading />}
        {data && !rows.length && <Empty mark="0" title={q ? '没有找到这位选手' : status === 'confirmed' ? '没有待签到的选手' : status ? '还没有人签到' : '还没有确认参赛的选手'}></Empty>}
        {rows.length > 0 && (
          <div className="table-wrap" aria-busy={loading}>
            <table className="table table--fixed table--stack">
              <colgroup><col style={{ width: '30%' }} /><col style={{ width: '20%' }} /><col style={{ width: '18%' }} /><col style={{ width: '20%' }} /><col style={{ width: '12%' }} /></colgroup>
              <thead><tr><th>选手</th><th>手机号</th><th>状态</th><th>签到时间</th><th className="actions">操作</th></tr></thead>
              <tbody>
                {rows.map(a => (
                  <tr key={a.id}>
                    <td className="person"><b>{a.details?.name}</b><span>{a.details?.org || '—'}</span></td>
                    <td className="num" data-label="手机号">{a.details?.phone}</td>
                    <td data-label="状态"><Badge status={a.status} /></td>
                    <td className="num muted" data-label="签到时间">{a.status === 'checkedIn' ? formatFull(checkedInAt(a)) : '—'}</td>
                    <td className="actions">
                      {a.status === 'confirmed' && <button type="button" className="btn btn--primary btn--sm" onClick={() => { setVerified(false); setTarget(a) }}>签到</button>}
                      {a.status === 'checkedIn' && <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setUndoReason(''); setUndoing(a) }}>撤销签到</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager pagination={data?.pagination} onPage={p => update({ page: String(p) })} />
      </div>
      <ConfirmDialog open={!!undoing} title={`撤销 ${undoing?.details?.name || ''} 的签到？`} confirmLabel="撤销签到" tone="danger" busy={busy} confirmDisabled={!undoReason.trim()} onConfirm={undoCheckIn} onCancel={() => setUndoing(null)}>
        <Field label="原因" required count={undoReason.length} max={1000}><textarea className="textarea" aria-label="撤销原因" value={undoReason} maxLength={1000} onChange={e => setUndoReason(e.target.value)} /></Field>
      </ConfirmDialog>
      <ConfirmDialog open={!!target} title="核验身份并签到" confirmLabel="完成签到" busy={busy} confirmDisabled={!verified} onConfirm={checkIn} onCancel={() => setTarget(null)}>
        {target && <>
          <dl className="kv dialog__kv">
            <dt>姓名</dt><dd>{target.details?.name}</dd>
            <dt>手机号</dt><dd className="mono">{target.details?.phone}</dd>
            <dt>学校 / 单位</dt><dd>{target.details?.org || '—'}</dd>
          </dl>
          <label className="check">
            <input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} />
            <span>我已现场核验本人有效证件，与报名信息一致</span>
          </label>
        </>}
      </ConfirmDialog>
    </Page>
  )
}
