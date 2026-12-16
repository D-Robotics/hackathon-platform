import './role-transfer.css'
import { useEffect, useState } from 'react'
import { Alert, Loading } from './ui'
import { errorMessage } from '../lib/api'
import * as ddc from '../lib/ddc'

// Shared by staff/judge assignment and invitations; confirmation carries the exact
// application version shown here. The backend rechecks obligations in its transaction.
export function useRoleTransfer(user, enabled = true) {
  const [state, setState] = useState(null), [accepted, setAccepted] = useState(false), [revision, setRevision] = useState(0)
  const reload = () => { setAccepted(false); setState(null); setRevision(n => n + 1) }
  useEffect(() => {
    let live = true; setAccepted(false); setState(null)
    if (user && enabled) ddc.transferPreview(user).then(info => { if (live) setState({ user, info }) }, error => { if (live) setState({ user, error }) })
    return () => { live = false }
  }, [user, enabled, revision])
  if (!user || !enabled) return { ready: true, extra: [], notice: null, reload }
  if (state?.user !== user) return { ready: false, extra: [], notice: <Loading>正在核对报名与设备…</Loading>, reload }
  if (state.error) return { ready: false, extra: [], notice: <Alert tone="danger" title="无法核对转任条件" action={<button type="button" className="btn btn--ghost btn--sm" onClick={reload}>重试</button>}>{errorMessage(state.error)}</Alert>, reload }
  const { info } = state
  if (info.blockers.length) return { ready: false, extra: [], reload, notice: <Alert tone="warn" title="暂时不能转任">{info.blockers.map(message => <p key={message}>{message}</p>)}</Alert> }
  if (!info.needsTransfer) return { ready: true, extra: [], notice: null, reload }
  return {
    ready: accepted, reload,
    extra: accepted ? [{ confirm: true, registrationId: info.registration.id, version: info.registration.version }] : [],
    notice: <div className="role-transfer-notice stack-sm">
      <p>该账号已有报名。转任后退出选手参赛，原报名和审核记录保留，可在个人中心查看。</p>
      <label className="check"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /><span>确认退出参赛并转任工作身份</span></label>
    </div>,
  }
}
