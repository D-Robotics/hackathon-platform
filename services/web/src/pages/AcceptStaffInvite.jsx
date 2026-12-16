import { useRoleTransfer } from '../components/RoleTransfer'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Page } from '../components/Shell'
import { Alert, Loading, useToast } from '../components/ui'
import { errorMessage } from '../lib/api'
import { formatFull } from '../lib/format'
import * as ddc from '../lib/ddc'
import { STAFF_ROLES, normalRoles } from '../lib/permissions'
import { useSession } from '../session'

export default function AcceptStaffInvite() {
  const [params] = useSearchParams(), token = params.get('token') || ''
  const navigate = useNavigate(), toast = useToast(), { refresh, me } = useSession()
  const [offer, setOffer] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0)
  useEffect(() => {
    let live = true; setOffer(null); setError(null)
    if (token) ddc.previewStaffInvitation(token).then(r => { if (live) setOffer(r) }, e => { if (live) setError(e) })
    return () => { live = false }
  }, [token, revision])
  const invalid = error?.code === 'INVITATION_INVALID', dead = invalid || (error && !offer)
  const transfer = useRoleTransfer(me?.id, !!offer && !dead)
  const organiser = offer?.kind === 'organiser' || offer?.roles?.includes('applicationReviewer')
  async function accept() {
    if (busy || !offer || dead || !transfer.ready) return
    setBusy(true); setError(null)
    try {
      const r = await ddc.acceptStaffInvite(token, ...transfer.extra)
      toast(r.organiser ? '已加入组织方' : `已获得${normalRoles(r.roles).map(x => STAFF_ROLES[x]).join('、')}权限`)
      await refresh(); navigate('/', { replace: true })
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return <Page><div className="login">
    <div className="login__intro"><h1 className="ui-title">{offer ? organiser ? '接受组织方邀请' : '接受工作人员邀请' : '接受活动邀请'}</h1></div>
    {!token && <Alert tone="danger" title="邀请链接不完整">请重新打开完整的邀请链接。</Alert>}
    {error && <Alert tone="danger" title={dead ? '这个邀请不能使用' : '没有接受成功'}>{invalid ? '邀请已被接受、已撤销或已过期，请联系组织方。' : errorMessage(error)}</Alert>}
    {token && !offer && !error && <Loading />}
    {error && !invalid && !offer && <button type="button" className="btn btn--ghost" onClick={() => setRevision(n => n + 1)}>重试</button>}
    {offer && !dead && <>
      <dl className="detail invite-offer"><div><dt>邀请对象</dt><dd>{offer.recipientLabel}</dd></div><div><dt>活动权限</dt><dd>{offer.kind === 'organiser' ? '活动管理' : normalRoles(offer.roles).map(r => STAFF_ROLES[r]).join('、')}</dd></div><div><dt>有效期至</dt><dd>{formatFull(offer.expiresAt)}</dd></div></dl>
      {transfer.notice}
      <div><button type="button" className="btn btn--primary btn--lg" disabled={busy || !transfer.ready} onClick={accept}>{busy ? '处理中…' : '接受邀请'}</button></div>
    </>}
  </div></Page>
}
