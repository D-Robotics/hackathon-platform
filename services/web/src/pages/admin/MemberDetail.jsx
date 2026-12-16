import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Alert, Badge, Loading, Modal } from '../../components/ui'
import { useSession } from '../../session'
import AccountSecurity from './AccountSecurity'
import UserId from '../../components/UserId'
import * as ddc from '../../lib/ddc'
import { LABELS, FIELD_BY_KEY, applicationLabel, isVisible } from '../../lib/application'
import { errorMessage } from '../../lib/api'
import { personName } from '../../lib/format'
import { STAFF_ROLES, normalRoles } from '../../lib/permissions'

export default function MemberDetail({ person, onClose, onMessage }) {
 const session = useSession()
 const registrationId = person.registrationId || person.id, registrationStatus = person.registrationStatus || person.status
 const [application, setApplication] = useState(null), [error, setError] = useState(null)
 useEffect(() => { let live = true; if (registrationId) ddc.applicationDetail(registrationId).then(r => { if(live) setApplication(r) }, e => { if(live) setError(e) }); return () => { live = false } }, [registrationId])
 const role = person.role || (person.group ? `${person.group} 组评委` : person.roles ? '工作人员' : person.id ? '选手' : '成员')
 // A player's full application, notes and decisions live on the 报名审核 page.
 const review = registrationId && <Link className="btn btn--ghost" to={`/admin/applications/${registrationId}`}>查看原报名</Link>
 const messaging = onMessage && session?.access?.admin && <button type="button" className="btn btn--primary" onClick={onMessage}>发私信</button>
 return <Modal title={personName(person.name) || person.user} onClose={onClose} actions={review || messaging ? <>{review}{messaging}</> : undefined}>
   <UserId value={person.user} />
   {session?.access?.admin && person.user !== session?.me?.id && <AccountSecurity user={person.user} />}
   <dl className="detail member-detail">
     <div><dt>身份</dt><dd>{role}</dd></div>
     <div><dt>邮箱</dt><dd>{person.email || '未提供'}</dd></div>
     {person.roles && <div><dt>权限</dt><dd>{normalRoles(person.roles).map(r => STAFF_ROLES[r]).join('、') || '未授权'}</dd></div>}
     {registrationStatus && <div><dt>报名状态</dt><dd><Badge roleTransfer={application?.roleTransfer || person.roleTransfer} status={application?.status || registrationStatus} /></dd></div>}
     {person.id && <div><dt>所属团队</dt><dd>{person.team ? `${person.team.name}${person.team.captain ? ' · 队长' : ''}` : '尚未组队'}</dd></div>}
   </dl>
   {registrationId && !application && !error && <Loading />}
   {error && <Alert tone="danger" title="无法加载报名详情">{errorMessage(error)}</Alert>}
   {application && <><h3 className="ui-h3">报名信息</h3><dl className="detail member-detail">{Object.entries(LABELS).filter(([key]) => application.details?.[key] !== undefined && (!FIELD_BY_KEY[key] || isVisible(FIELD_BY_KEY[key],application.details))).map(([key]) => <div key={key}><dt>{applicationLabel(key, application.details)}</dt><dd>{Array.isArray(application.details?.[key]) ? application.details[key].join('、') : typeof application.details?.[key] === 'boolean' ? (application.details[key] ? '已确认' : '未确认') : application.details?.[key] ?? '未填写'}</dd></div>)}</dl></>}
 </Modal>
}
