import { Link, useSearchParams } from 'react-router'
import { useRoleTransfer } from '../../components/RoleTransfer'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Page } from '../../components/Shell'
import { ActionButton, Alert, Badge, ConfirmDialog, Field, Loading, Modal, useAction } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { allPages } from '../../lib/csv'
import * as ddc from '../../lib/ddc'
import { formatFull, personName } from '../../lib/format'
import * as judging from '../../lib/judging'
import { STAFF_ROLES, normalRoles } from '../../lib/permissions'
import { useSession } from '../../session'
import StaffPermissions from './StaffPermissions'
import { AccountSearch, GroupBoxes, MemberTable, Note, Section, ToolbarSlots, organiserProblem } from './memberParts'
import { Pager, SearchBox } from './useApplications'
import { LoginUsers, MemberStatistics } from './MemberTraffic'

const roleText = roles => normalRoles(roles).map(r => STAFF_ROLES[r]).join('、')
const KINDS = { staff: '工作人员', judge: '评委', organiser: '组织者' }
const who = p => personName(p.name) || p.user

// Everyone holding a role in this event: invitations, organisers, staff, judges, participants.
// Each section adds people the same way (find an account, then confirm in a dialog); deleting
// anyone but a judge is for the event owner alone. An action someone cannot take stays visible, greyed,
// except owner-only deletion: for other viewers that column is left out.
export default function Members() {
  const [params, setParams] = useSearchParams()
  const tabs = [['users','登录用户'],['players','选手'],['organisers','组织方'],['staff','工作人员'],['judges','评委'],['invites','邀请']]
  const tab = tabs.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'users'
  const [refreshVersion, setRefreshVersion] = useState(0)
  // The player search lives in the URL beside the tab, so it survives switching categories.
  const q = params.get('q') || ''
  const transfer = params.get('transfer') === 'active' ? 'active' : ''
  const search = useCallback(value => setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set('q', value); else next.delete('q'); return next }), [setParams])
  // All member categories share one invitation entry; the 邀请 tab retains the history.
  const [inviting, setInviting] = useState(false)
  // Toolbar slots where the 组织方 / 工作人员 / 评委 account searches render, right of the tabs.
  const [slots, setSlots] = useState({})
  const slotRefs = useMemo(() => Object.fromEntries(['organisers', 'staff', 'judges'].map(k => [k, el => { if (el) setSlots(s => (s[k] === el ? s : { ...s, [k]: el })) }])), [])
  const owner = !!useSession()?.access?.owner
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => ddc.members().then(d => { setData(d); setError(null) }, setError), [])
  useEffect(() => { load() }, [load])
  const { busy, error: actionError, setError: setActionError, run } = useAction(load)
  // confirm: { title, label, action, done, after }; judge: { person, group, adding }
  const [confirm, setConfirm] = useState(null)
  const [judge, setJudge] = useState(null)
  const [editingStaff, setEditingStaff] = useState(null)
  const [removingStaff, setRemovingStaff] = useState(null), [recentlyRemoved, setRecentlyRemoved] = useState(null)
  const roleTransfer = useRoleTransfer(judge?.person?.user)
  const ask = c => { setActionError(null); setConfirm(c) }
  const editJudge = j => { setActionError(null); setJudge(j) }
  const organisers = data ? data.organisers.map(o => o.user) : []
  return (
    <Page wide>
      <div className="page-head member-page-head">
        <div><h1 className="ui-h2">成员与权限</h1></div>
        <MemberStatistics onRefresh={() => setRefreshVersion(v => v + 1)} />
      </div>
      {recentlyRemoved?.registrationId && <Alert title={`${who(recentlyRemoved)} 的工作身份已删除`} action={<><Link className="btn btn--ghost btn--sm" to={`/admin/applications/${recentlyRemoved.registrationId}`}>查看原报名</Link><button type="button" className="btn btn--quiet btn--sm" onClick={() => setRecentlyRemoved(null)}>收起</button></>} />}
      {/* One card with the tabs in its toolbar, as on the other admin pages; each tab shows its sections inside. */}
      <ToolbarSlots.Provider value={slots}>
      <div className="card card--flush">
      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="成员分类">{tabs.map(([key,label]) => <button type="button" role="tab" key={key} aria-selected={tab === key} onClick={() => setParams(prev => { const next = new URLSearchParams(prev); next.set('tab',key); return next })}>{label}</button>)}</div>
        <span className="toolbar__spacer" />
        {tab === 'players' && <SearchBox label="搜索选手" placeholder="姓名或账号 ID" value={q} onChange={search} />}
        {tab === 'players' && <label className="field">报名类型<select className="select" aria-label="报名类型" value={transfer} onChange={e => setParams(prev => { const next = new URLSearchParams(prev); if (e.target.value) next.set('transfer', e.target.value); else next.delete('transfer'); return next })}><option value="">全部报名</option><option value="active">转任记录</option></select></label>}
        {tab === 'users' && <SearchBox label="搜索登录用户" placeholder="姓名或账号 ID" value={q} onChange={search} />}
        {Object.entries(slotRefs).map(([key, ref]) => <div key={key} ref={ref} className="toolbar-slot" hidden={tab !== key} />)}
        <button type="button" className="btn btn--primary btn--sm" onClick={() => setInviting(true)}>发出邀请</button>
      </div>
      <Invitations owner={owner} hidden={tab !== 'invites'} creating={inviting} onCreating={setInviting} />
      {error && <div className="card-pad"><Alert tone="danger" title="无法加载成员" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></div>}
      {!data && !error && <Loading />}
      {data && (
        <div hidden={tab !== 'organisers'}><Section label="组织方">
          {owner && <AccountSearch label="查找组织者账号" slot="organisers" onPick={p => {
            const problem = organiserProblem(organisers, p.user)
            ask({ title: `把 ${who(p)} 设为组织者？`, label: '设为组织者', problem: p.user === data.owner.user ? '这是活动所有者' : problem, action: () => ddc.saveOrganisers([...organisers, p.user], data.settingsVersion), done: '组织者已添加' })
          }} />}
          <MemberTable head={['身份']} rows={[{ ...data.owner, role: '活动所有者' }, ...data.organisers.map(o => ({ ...o, role: '组织者' })), ...(data.reviewStaff || []).map(o => ({ ...o, role: roleText(o.roles?.length ? o.roles : ['applicationReviewer']), reviewGrant: true }))]} cells={p => [p.role]}
            actions={(owner || data.reviewStaff?.length > 0) ? (p => p.reviewGrant ? <><button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditingStaff(p)}>调整权限</button>{owner && <button type="button" className="btn btn--danger btn--sm" onClick={() => setRemovingStaff(p)}>删除</button>}</> : p.role === '组织者' && owner && <ActionButton type="button" className="btn btn--danger btn--sm" onClick={() => ask({ title: `删除组织者 ${who(p)}？`, label: '删除', danger: true, action: () => ddc.saveOrganisers(organisers.filter(u => u !== p.user), data.settingsVersion), done: '组织者已删除', after: () => setRecentlyRemoved(p) })}>删除</ActionButton>) : undefined} />
        </Section></div>
      )}
      <div hidden={tab !== 'staff'}><StaffPermissions owner={owner} onChanged={load} refreshKey={data} onRemoved={setRecentlyRemoved} /></div>
      <StaffPermissions editorOnly editorPerson={editingStaff} onEditorClose={() => setEditingStaff(null)} removalPerson={removingStaff} onRemovalClose={() => setRemovingStaff(null)} onRemoved={setRecentlyRemoved} onChanged={load} />
      {data && (
        <div hidden={tab !== 'judges'}><Section id="judges-title" title="初赛评委">
          <AccountSearch label="查找评委账号" slot="judges" onPick={p => editJudge({ person: p, group: 'A', adding: true })} />
          {data.judges.length
            ? <MemberTable head={['组别']} rows={data.judges} cells={j => [`${j.group} 组`]}
              actions={j => <>
                <ActionButton hideReason type="button" className="btn btn--ghost btn--sm" reason={j.hasTasks ? '已有初赛评审任务' : ''} onClick={() => editJudge({ person: j, group: j.group })} aria-label="调整组别">调整</ActionButton>
                {<ActionButton hideReason type="button" className="btn btn--danger btn--sm" reason={j.hasTasks ? '已有初赛评审任务' : ''} onClick={() => ask({ title: `删除评委 ${who(j)}？`, label: '删除', danger: true, action: () => judging.removeRole(j.user), done: '评委已删除' })}>删除</ActionButton>}
              </>} />
            : <Note>还没有评委。</Note>}
        </Section>
        </div>
      )}
      <div hidden={tab !== 'players'}><Players owner={owner} ask={ask} q={q} transfer={transfer} /></div>
      {tab === 'users' && <LoginUsers q={q} refreshVersion={refreshVersion} />}
      </div>
      </ToolbarSlots.Provider>
      {judge && (
        <Modal title={judge.adding ? `设为评委 · ${who(judge.person)}` : `调整组别 · ${who(judge.person)}`} onClose={() => setJudge(null)} busy={!!busy} dirty={judge.group !== (judge.person.group || 'A')}
          onSave={() => roleTransfer.ready && run('judge', () => judging.assignRole(judge.person.user, judge.group, ...roleTransfer.extra), '评委组别已保存')}
          actions={<button type="button" className="btn btn--primary" disabled={!!busy || !roleTransfer.ready || (!judge.adding && judge.group === judge.person.group)}
            onClick={async () => { if (await run('judge', () => judging.assignRole(judge.person.user, judge.group, ...roleTransfer.extra), judge.adding ? `${who(judge.person)} 已设为 ${judge.group} 组评委` : `已改为 ${judge.group} 组`)) setJudge(null) }}>{judge.adding ? '设为评委' : '保存'}</button>}>
          {actionError && <Alert tone="danger" title="操作没有完成">{errorMessage(actionError)}</Alert>}
          <span className="mono muted small">{judge.person.user}</span>
          {roleTransfer.notice}
          <GroupBoxes name="member-judge-group" value={judge.group} onChange={g => setJudge(j => ({ ...j, group: g }))} />
        </Modal>
      )}
      <ConfirmDialog open={!!confirm} title={confirm?.title || ''} confirmLabel={confirm?.label || '确认'} tone={confirm?.danger ? 'danger' : 'primary'} busy={!!busy} confirmDisabled={!!confirm?.problem}
        onConfirm={async () => { if (await run('confirm', confirm.action, confirm.done)) { confirm.after?.(); setConfirm(null) } }} onCancel={() => setConfirm(null)}>
        {confirm?.problem && <Alert tone="warn">{confirm.problem}</Alert>}
        {actionError && <Alert tone="danger">{errorMessage(actionError)}</Alert>}
      </ConfirmDialog>
    </Page>
  )
}

// Staff and organiser invitations (/api/ddc) and judge invitations in one list.
// The list shows on the 邀请 tab only; the dialog opens from any tab (邀请评委 sits on 评委).
function Invitations({ owner, hidden, creating, onCreating }) {
  const [invites, setInvites] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try {
      const [staff, judges] = await Promise.all([allPages((page, limit) => ddc.staffInvitations({ page, limit }), 'invitations'), allPages((page, limit) => judging.invitations({ page, limit }), 'invitations')])
      setInvites([...staff, ...judges.map(i => ({ ...i, kind: 'judge' }))].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))))
      setError(null)
    } catch (e) { setError(e) }
  }, [])
  useEffect(() => { load() }, [load])
  const { busy, error: actionError, setError: setActionError, run } = useAction(load)
  const [revoking, setRevoking] = useState(null)
  const [status, setStatus] = useState(''), [page, setPage] = useState(1)
  const statusLabels = { pending: '待接受', accepted: '已接受', revoked: '已撤销', expired: '已过期' }
  const filtered = (invites || []).filter(i => !status || i.status === status)
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)))
  const rows = filtered.slice((currentPage - 1) * 20, currentPage * 20)
  // 发出邀请 sits in the members toolbar; a new dialog starts without the last error.
  useEffect(() => { if (creating) setActionError(null) }, [creating, setActionError])
  const detail = i => i.kind === 'judge' ? `${i.group} 组` : i.kind === 'organiser' ? '' : roleText(i.roles)
  return (
    <>
    <div hidden={hidden}><Section label="邀请">
      <div className="row"><label className="field">邀请状态<select className="select" aria-label="邀请状态" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}><option value="">全部状态</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      {error && <Alert tone="danger" title="无法加载邀请">{errorMessage(error)}</Alert>}
      {invites && (rows.length
        // The same table layout as the other member tabs.
        ? <MemberTable first={['姓名或备注', i => <div className="stack-sm"><b>{i.recipientLabel || i.email}</b>{i.acceptedBy && <span className="muted small">{i.acceptedName || i.acceptedBy}</span>}</div>]} head={['身份', '状态', '时间']} widths={[172, 112, 192]} actionsWidth={100} rows={rows} rowKey={i => i.kind + i._id}
          cells={i => [[KINDS[i.kind], detail(i)].filter(Boolean).join(' · '), <span className={`badge badge--${i.status === 'accepted' ? 'confirmed' : i.status === 'pending' ? 'pending' : 'draft'}`}>{statusLabels[i.status] || i.status}</span>, <span key="t" className="small">{i.status === 'accepted' && i.acceptedAt ? <>接受于 {formatFull(i.acceptedAt)}</> : i.status === 'pending' ? <>有效期至 {formatFull(i.expiresAt)}</> : <>邀请于 {formatFull(i.createdAt)}</>}</span>]}
          actions={i => i.status === 'pending' && <ActionButton hideReason type="button" className="btn btn--danger btn--sm" reason={i.kind === 'organiser' && !owner ? '仅活动所有者可撤销' : ''} onClick={() => { setActionError(null); setRevoking(i) }}>撤销</ActionButton>} />
        : <Note>{status ? '没有符合条件的邀请。' : '没有邀请记录。'}</Note>)}
      {invites && <Pager pagination={{ page: currentPage, limit: 20, total: filtered.length, hasMore: currentPage * 20 < filtered.length }} onPage={setPage} />}
      </Section></div>
      {creating && <InviteDialog owner={owner} busy={!!busy} error={actionError} run={run} onClose={() => onCreating(false)} />}
      <ConfirmDialog open={!!revoking} title={`撤销给 ${revoking?.recipientLabel || revoking?.email || ''} 的邀请？`} confirmLabel="撤销邀请" tone="danger" busy={!!busy}
        onConfirm={async () => { if (await run('revoke', () => revoking.kind === 'judge' ? judging.revokeInvitation(revoking._id) : ddc.revokeStaffInvite(revoking._id), '邀请已撤销')) setRevoking(null) }} onCancel={() => setRevoking(null)}>
        {actionError && <Alert tone="danger">{errorMessage(actionError)}</Alert>}
      </ConfirmDialog>
    </>
  )
}

// only: the kinds offered (the 评审 page passes ['judge']); all three by default.
export function InviteDialog({ owner, only, busy, error, run, onClose }) {
  const [kind, setKind] = useState(only?.[0] || 'staff')
  const [recipientLabel, setRecipientLabel] = useState('')
  const [roles, setRoles] = useState([])
  const [group, setGroup] = useState('A')
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState('')
  const copy = () => (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => setCopied('已复制'), () => setCopied('复制失败，请手动选中链接复制'))
  const chosen = normalRoles(roles)
  const path = created?.kind === 'judge' ? 'judge-invite' : 'staff-invite'
  const link = created && `${window.location.origin}${import.meta.env.BASE_URL}${path}?token=${created.token}`
  const ready = !!recipientLabel.trim() && (kind !== 'staff' || chosen.length > 0)
  async function submit() {
    const address = recipientLabel.trim()
    let r
    const send = { staff: () => ddc.inviteStaff(address, chosen), judge: () => judging.invite(address, group), organiser: () => ddc.inviteOrganiser(address) }[kind]
    if (await run('invite', async () => { r = await send() }, '邀请已创建')) setCreated({ ...r, kind })
  }
  const kinds = Object.entries(KINDS).filter(([k]) => (k !== 'organiser' || owner) && (!only || only.includes(k)))
  return (
    <Modal title={only?.length === 1 ? `邀请${KINDS[only[0]]}` : '发出邀请'} onClose={onClose} busy={busy} dirty={!created && (!!recipientLabel || roles.length > 0 || group !== 'A')} actions={!created && <button type="button" className="btn btn--primary" disabled={busy || !ready} onClick={submit}>创建邀请</button>}>
      {error && !created && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
      {created ? (
        <Alert tone="warn" title={`给 ${created.recipientLabel || created.email} 的邀请链接（只显示这一次）`} action={<><button type="button" className="btn btn--ghost btn--sm" onClick={copy}>复制链接</button>{copied && <span className="small" role="status">{copied}</span>}</>}>
          <span className="mono break">{link}</span>
        </Alert>
      ) : <>
        {kinds.length > 1 && <div className="tabs" role="tablist" aria-label="邀请身份">
          {kinds.map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>{name}</button>)}
        </div>}
        <Field label="姓名或备注"><input className="input" type="text" placeholder="例如：张老师 / A 组评委" value={recipientLabel} maxLength={100} onChange={e => setRecipientLabel(e.target.value)} /></Field>
        {kind === 'staff' && <fieldset className="field">
          <legend className="field__label">权限</legend>
          <div className="row">{Object.entries(STAFF_ROLES).map(([key, name]) => {
            const implied = key === 'hardwareOperator' && roles.includes('hardwareManager')
            return <label className="check" key={key}><input type="checkbox" disabled={implied} checked={roles.includes(key) || implied} onChange={e => setRoles(list => e.target.checked ? [...list, key] : list.filter(r => r !== key))} /><span>{name}</span></label>
          })}</div>
        </fieldset>}
        {kind === 'judge' && <GroupBoxes name="invite-judge-group" value={group} onChange={setGroup} />}
      </>}
    </Modal>
  )
}

function Players({ owner, ask, q, transfer }) {
  // A new search starts on page 1.
  const [paging, setPaging] = useState({ q, transfer, page: 1 })
  const page = paging.q === q && paging.transfer === transfer ? paging.page : 1
  const setPage = p => setPaging({ q, transfer, page: p })
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => ddc.players({ q, page, limit: 20, ...(transfer ? { transfer } : {}) }).then(r => { setData(r); setError(null) }, setError), [q, page, transfer])
  useEffect(() => { load() }, [load])
  return (
    <Section label="选手">
      {error && <Alert tone="danger" title="无法加载选手">{errorMessage(error)}</Alert>}
      {!data && !error && <Loading />}
      {data && (data.players.length
        ? <MemberTable head={['报名状态', '团队', '报名时间']} widths={[176, 168, 208]} actionsWidth={112} rows={data.players} rowKey={p => p.id}
          cells={p => [<Badge key="s" rejectionMode={p.rejectionMode} status={p.status} roleTransfer={p.roleTransfer} />, p.team ? `${p.team.name}${p.team.captain ? ' · 队长' : ''}` : '—', <span key="t" className="num nowrap">{formatFull(p.createdAt)}</span>]}
          actions={owner && (p => <ActionButton hideReason type="button" className="btn btn--danger btn--sm" reason={p.team ? '选手仍在团队中，先在团队页把其移出' : ''} onClick={() => ask({ title: `删除 ${who(p)} 的报名？`, label: '删除', danger: true, action: () => ddc.deletePlayer(p.id, p.version), done: '报名已删除', after: load })}>删除</ActionButton>)} />
        : <Note>{transfer ? '没有符合条件的报名。' : q ? '没有符合条件的选手。' : '还没有选手报名。'}</Note>)}
      {data && <Pager pagination={data.pagination} onPage={setPage} />}
    </Section>
  )
}
