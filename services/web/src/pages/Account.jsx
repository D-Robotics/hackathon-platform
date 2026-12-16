import { useEventAvailability } from '../lib/use-event-availability'
import { useState } from 'react'
import { Link } from 'react-router'
import { Page } from '../components/Shell'
import { useSession } from '../session'
import { Alert, Field, Modal, ConfirmDialog } from '../components/ui'
import { errorMessage } from '../lib/api'
import { post } from '../lib/api'
import { clearSession } from '../lib/token'
import Notifications from '../components/Notifications'
import { Icon } from '../components/ReferenceVisuals'
import '../styles/account-center.css'
import FollowingColumns from '../components/FollowingColumns'
import { updateDisplayName } from '../lib/auth'
import { statusBadge } from '../lib/application'
import { can } from '../lib/permissions'

export default function Account() {
  const { galleryOpen } = useEventAvailability()
  const { me, access, refresh, refreshUnread, unread } = useSession()
  const [exitAll, setExitAll] = useState(false), [exitBusy, setExitBusy] = useState(false), [exitError, setExitError] = useState(null)
  async function logoutAll() { setExitBusy(true); try { await post('/api/ddc/logout-all', {}); clearSession('SESSION_REVOKED') } catch(e) { setExitError(e) } finally { setExitBusy(false) } }
  const [displayName, setDisplayName] = useState(null)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [saved, setSaved] = useState(false)
  const currentName = displayName ?? me?.name ?? ''
  async function saveName(e) {
    e.preventDefault()
    if (saving || !currentName.trim() || currentName.trim() === me?.name) return
    setSaving(true); setSaveError(null); setSaved(false)
    try { const result = await updateDisplayName(currentName.trim()); setDisplayName(result.name); await refresh(); setDisplayName(null); setSaved(true); setEditing(false) }
    catch (error) { setSaveError(error) }
    finally { setSaving(false) }
  }
  const [copyState, setCopyState] = useState('')
  const work = access?.admin || access?.staff || access?.judge
  const registered = access?.status && !['unregistered', 'incomplete', 'draft'].includes(access.status)
  const roles = [access?.admin && '管理员', access?.staff && (access.permissions?.review ? '组织方' : '工作人员'), access?.judge && '评委', registered && '报名用户'].filter(Boolean)
  async function copyId() {
    try { await navigator.clipboard.writeText(me.id); setCopyState('已复制') }
    catch { setCopyState('请选中上方 User ID 复制') }
  }
  return <Page className="account-page">
    <div className="page-head"><div><h1 className="ui-h2">个人中心</h1></div></div>
    <section className="account-identity" aria-label="我的账号">
      <div className="account-person">
        <span className="account-person-icon" aria-hidden="true"><Icon name="user" /></span>
        <div><div className="account-display"><h2>{me?.name || '未设置活动显示名称'}</h2>
          <button className="account-edit" aria-label="编辑活动显示名称" onClick={() => { setDisplayName(me?.name || ''); setSaveError(null); setSaved(false); setEditing(true) }}><Icon name="edit" /></button></div>
          <p>{roles.length ? roles.join(' · ') : '普通用户'}</p>
        </div>
      </div>
      <div className="account-id"><span>平台 User ID</span><div><code>{me?.id}</code><button className="account-copy" onClick={copyId} aria-label="复制 User ID">复制</button></div>
        {copyState && <small role="status">{copyState}</small>}
      </div>
      {saved && <p role="status" className="small">活动显示名称已保存</p>}
      {editing && <Modal title="编辑活动显示名称" busy={saving} onClose={() => setEditing(false)} footer={<>
        <button className="btn btn--ghost" disabled={saving} onClick={() => setEditing(false)}>取消</button>
        <button className="btn btn--primary" form="account-name-form" type="submit" disabled={saving || !currentName.trim() || currentName.trim() === me?.name}>{saving ? '保存中…' : '保存名称'}</button>
      </>}>
        <form id="account-name-form" className="stack-sm" onSubmit={saveName}>
          <Field label="活动显示名称">
            <input autoFocus className="input" aria-label="活动显示名称" value={currentName} maxLength={80} required disabled={saving} onChange={e => { setDisplayName(e.target.value); setSaveError(null) }} />
          </Field>
          {saveError && <Alert tone="danger" title="保存失败">{errorMessage(saveError)}</Alert>}
        </form>
      </Modal>}
    <section className="account-settings" aria-labelledby="account-security">
      <h2 className="ui-h3" id="account-security">登录与安全</h2>
      <button type="button" className="btn btn--danger account-signout" onClick={() => { setExitError(null); setExitAll(true) }}><Icon name="logout" />退出全部设备</button>
    </section>
    </section>
    <FollowingColumns className="account-layout"><div className="account-sections" role="region" aria-label="账号与活动入口">
    {work && access.hasRegistration && <section className="card stack" aria-labelledby="account-registration-record"><h2 id="account-registration-record" className="ui-h3">报名记录</h2><div><Link className="btn btn--ghost" to="/me">查看报名记录</Link></div></section>}
    {!work && <section className="account-event" aria-labelledby="account-application">
      <header className="account-event-head"><h2 id="account-application" className="ui-h3">参赛服务</h2>
        {galleryOpen && <Link className="account-gallery" to="/gallery" aria-label="查看项目">浏览公开作品<Icon name="chevron" size={15} /></Link>}
      </header>
      <div className="account-registration">
        <div><span>我的报名</span><strong>{statusBadge(access.status || 'unregistered', access.stage, access.roleTransfer, access.rejectionMode).label}</strong></div>
        <Link className="btn btn--primary" to={registered ? '/me' : '/apply'}>{registered ? '查看我的报名' : '开始报名'}</Link>
      </div>
      {access.approved && <nav className="account-services" aria-label="参赛服务入口">
        <ServiceLink to="/team" icon="team" title="团队管理" detail="查看队伍和成员，处理组队申请" />
        {['confirmed','checkedIn'].includes(access.status) && <ServiceLink to="/devices" icon="chip" title="硬件实验室" detail="查询设备余量，跟踪借用申请" />}
        <ServiceLink to="/project" icon="upload" title="我的作品" detail="编辑项目资料，查看作品提交状态" />
      </nav>}
    </section>}
    <ConfirmDialog open={exitAll} title="退出全部设备？" tone="danger" confirmLabel="退出全部设备" busy={exitBusy} onConfirm={logoutAll} onCancel={() => setExitAll(false)}><p>包括当前设备，所有平台登录都将失效，需要重新登录。</p>{exitError && <Alert tone="danger" title="退出失败，请重试">{errorMessage(exitError)}</Alert>}</ConfirmDialog>
    {work && <section className="card stack" aria-labelledby="account-work"><h2 id="account-work" className="ui-h3">我的工作台</h2><div className="row" style={{ flexWrap: 'wrap' }}>
      {access.admin && <Link className="btn btn--primary" to="/admin/overview">管理工作台</Link>}
      {access.staff && access.permissions?.review && <Link className="btn btn--primary" to="/admin/applications">报名审核</Link>}
      {access.admin && <Link className="btn btn--ghost" to="/admin/members">成员与权限</Link>}
      {access.staff && can(access, 'checkin') && <Link className="btn btn--ghost" to="/admin/check-in">现场签到</Link>}
      {access.staff && can(access, 'material') && <Link className="btn btn--ghost" to="/admin/materials">硬件管理</Link>}
      {access.judge && <Link className="btn btn--primary" to="/judging">评审任务</Link>}
      {galleryOpen && <Link className="btn btn--ghost" to="/gallery">查看项目</Link>}
    </div></section>}

    </div><div className="account-messages" role="region" aria-label="个人消息"><Notifications refreshKey={unread} onChange={refreshUnread} title="消息中心" /></div></FollowingColumns>
  </Page>
}

function ServiceLink({ to, icon, title, detail }) {
  return <Link className="btn account-service" to={to} aria-label={title}>
    <Icon name={icon} /><span><strong>{title}</strong><small>{detail}</small></span><Icon name="chevron" size={16} />
  </Link>
}
