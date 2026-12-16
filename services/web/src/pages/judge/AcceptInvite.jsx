import { useRoleTransfer } from '../../components/RoleTransfer'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Loading, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatFull } from '../../lib/format'
import * as judging from '../../lib/judging'
import { useSession } from '../../session'

// Opened from the invitation link (/app/judge-invite?token=…) after logging in. The link is
// single-use and makes whichever account accepts it a judge.
export default function AcceptInvite() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const toast = useToast()
  const { refresh, me } = useSession()
  const transfer = useRoleTransfer(me?.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // The link is read first, so the page names the group and a dead link offers no button.
  const [offer, setOffer] = useState(null)
  useEffect(() => {
    if (!token) return
    let live = true
    judging.previewInvitation(token).then(r => { if (live) setOffer(r) }, e => { if (live) setError(e) })
    return () => { live = false }
  }, [token])

  async function accept() {
    setBusy(true); setError(null)
    try {
      const r = await judging.acceptInvitation(token, ...transfer.extra)
      toast(`已成为 ${r.group} 组评委`)
      await refresh()
      navigate('/judging', { replace: true })
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  // A used, revoked or expired link offers nothing more; another failure (network) can be retried.
  const dead = error?.code === 'INVITATION_INVALID' || (error && !offer)
  const messages = {
    INVITATION_INVALID: '邀请无效、已撤销或已过期，请联系组织方重新发送。',
  }
  return (
    <Page>
      <div className="login">
        <div className="login__intro">
          
          <h1 className="ui-title">接受评委邀请</h1>
        </div>
        {!token && <Alert tone="danger" title="邀请链接不完整">请从邀请邮件或消息里重新打开完整链接。</Alert>}
        {error && <Alert tone="danger" title={offer ? '没有接受成功' : '这个邀请不能使用'}>{messages[error.code] || errorMessage(error)}</Alert>}
        {token && !offer && !error && <Loading />}
        {offer && !dead && <>
          <dl className="detail invite-offer">
            <div><dt>评委组</dt><dd>{offer.group} 组</dd></div>
            {offer.recipientLabel && <div><dt>邀请对象</dt><dd>{offer.recipientLabel}</dd></div>}
            <div><dt>有效期至</dt><dd>{formatFull(offer.expiresAt)}</dd></div>
          </dl>
          {transfer.notice}
          <div><button type="button" className="btn btn--primary btn--lg" disabled={busy || !transfer.ready} onClick={accept}>{busy ? '处理中…' : `接受邀请，成为 ${offer.group} 组评委`}</button></div>
        </>}
      </div>
    </Page>
  )
}
