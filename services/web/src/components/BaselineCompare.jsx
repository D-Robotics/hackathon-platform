import { useState } from 'react'
import { formatFull, personName } from '../lib/format'
import { EVIDENCE, LABELS } from '../lib/project'

// The frozen registration baseline (报名快照), one entry per team member:
// { user, name, registrationId, version, capturedAt, priorWork, onsiteWork, rdkPlan, aiNativePlan }.
// The fold stays compact: one column for the submitted project evidence and one for the
// selected member's declaration — the project side is never repeated for every member.
// The submitted evidence shows even when no snapshot was saved; the missing baseline is
// stated neutrally, no reason is inferred, and live registration values are never passed
// off as historical data.
// showId: the member's registration ID (their own project page); judges do not need it.
export function BaselineCompare({ baseline, evidence, showId = true }) {
  const entries = Array.isArray(baseline) ? baseline : []
  const [at, setAt] = useState(0)
  const entry = entries[Math.min(at, entries.length - 1)]
  return (
    <details className="baseline-compare">
      <summary>
        <span>对照报名快照</span>
        <span className="muted small">{entries.length ? `${entries.length} 位成员` : '无报名快照'}</span>
      </summary>
      <div className="baseline-compare__body">
        {entries.length > 1 && (
          <label className="baseline-compare__picker">
            <span>选择成员</span>
            <select className="select" value={entry.user} onChange={e => setAt(entries.findIndex(x => x.user === e.target.value))}>
              {entries.map(x => <option key={x.user} value={x.user}>{personName(x.name)}</option>)}
            </select>
          </label>
        )}
        <div className={`baseline-compare__grid${entries.length && evidence ? '' : ' baseline-compare__grid--single'}`}>
          {entries.length > 0 && (
            <div className="baseline-compare__col">
              <div className="baseline-compare__who">
                <b>{personName(entry.name)}</b>
                {/* Only the real registration ID is shown, exactly as recorded. */}
                {showId && entry.registrationId && <span className="mono muted small">{entry.registrationId}</span>}
              </div>
              <p className="baseline-compare__meta muted small">
                {[entry.version !== undefined && entry.version !== null ? `版本 ${entry.version}` : '', entry.capturedAt ? `记录于 ${formatFull(entry.capturedAt)}` : ''].filter(Boolean).join(' · ') || '报名快照'}
              </p>
              {EVIDENCE.map(k => (
                <p key={k}><b>{LABELS[k]}</b><span className={entry[k] ? '' : 'muted'}>{entry[k] || '未填写'}</span></p>
              ))}
            </div>
          )}
          {evidence && <div className="baseline-compare__col baseline-compare__col--project">
            <b className="baseline-compare__label">作品提交</b>
            {EVIDENCE.map(k => (
              <p key={k}><b>{LABELS[k]}</b><span>{evidence[k] || '未填写'}</span></p>
            ))}
          </div>}
        </div>
      </div>
    </details>
  )
}
