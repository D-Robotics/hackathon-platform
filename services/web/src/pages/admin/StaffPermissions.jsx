import { useCallback, useEffect, useState } from 'react'
import { Alert, ConfirmDialog, Modal, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { personName } from '../../lib/format'
import { STAFF_ROLES, normalRoles } from '../../lib/permissions'
import { AccountSearch, MemberTable, Note, Section } from './memberParts'
import { useRoleTransfer } from '../../components/RoleTransfer'
import { Pager } from './useApplications'

// 硬件管理 already includes everything 硬件借还 may do, so ticking it covers the lending box.
const roles = Object.entries(STAFF_ROLES)
const label = list => normalRoles(list).map(r => STAFF_ROLES[r]).join('、')

// Staff grants: find an account, then edit its roles in a dialog. Saving with no role ticked
// leaves the account unassigned; only the event owner may delete a grant outright.
export default function StaffPermissions({ owner = false, onChanged, editorOnly = false, editorPerson, onEditorClose, removalPerson, onRemovalClose, onRemoved, refreshKey }) {
  const toast = useToast()
  const [selected, setSelected] = useState(null), [removing, setRemoving] = useState(null), [publicMessage, setPublicMessage] = useState('')
  const [list, setList] = useState(null), [page, setPage] = useState(1), [error, setError] = useState(null), [busy, setBusy] = useState(false)
  const transfer = useRoleTransfer(selected?.user, !!selected?.roles?.length)
  const load = useCallback(async () => {
    try { setList(await ddc.staffPermissions({ page, limit: 20, group: 'staff' })) } catch (e) { setError(e) }
  }, [page])
  useEffect(() => { if (!editorOnly) load() }, [load, editorOnly, refreshKey])
  const open = r => { setSelected({ ...r, roles: normalRoles(r.roles), originalRoles: normalRoles(r.roles) }); setError(null) }
  useEffect(() => { if (editorPerson) open(editorPerson) }, [editorPerson])
  useEffect(() => { if (removalPerson) { setError(null); setPublicMessage(''); setRemoving(removalPerson) } }, [removalPerson])
  const closeEditor = () => { setSelected(null); onEditorClose?.() }
  const closeRemoval = () => { setRemoving(null); onRemovalClose?.() }
  async function attempt(fn, done) {
    setBusy(true); setError(null)
    try { await fn(); closeEditor(); closeRemoval(); if (!editorOnly) await load(); await onChanged?.(); toast(done); return true }
    catch (e) { setError(e); if (e.code === 'VERSION_CONFLICT') { closeEditor(); closeRemoval(); if (!editorOnly) await load() } }
    finally { setBusy(false) }
  }
  const problem = error && <Alert tone="danger" title="权限操作未完成">{error.code === 'VERSION_CONFLICT' ? '权限已被其他管理员修改，请重新选择账号。' : errorMessage(error)}</Alert>
  return <> {!editorOnly && <Section label="工作人员">
    {!selected && !removing && problem}
    <AccountSearch label="查找工作人员账号" slot="staff" onPick={open} />
    {list && (list.items.length
      ? <MemberTable head={['权限']} rows={list.items} cells={r => [[r.roles.length ? label(r.roles) : '未授权', r.judgeGroup && `${r.judgeGroup} 组评委`].filter(Boolean).join(' · ')]}
        actions={r => <>
          <button type="button" className="btn btn--ghost btn--sm" aria-label="调整权限" onClick={() => open(r)}>调整</button>
          {owner && <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setError(null); setPublicMessage(''); setRemoving(r) }}>删除</button>}
        </>} />
      : <Note>还没有工作人员。</Note>)}
    {list && <Pager pagination={list.pagination} onPage={setPage} />}
    </Section>}
    {selected && <Modal title={`调整权限 · ${personName(selected.name) || selected.user}`} onClose={closeEditor} busy={busy}
      dirty={JSON.stringify(normalRoles(selected.roles)) !== JSON.stringify(selected.originalRoles)}
      onSave={() => transfer.ready && attempt(() => ddc.saveStaffPermissions(selected.user, normalRoles(selected.roles), selected.version, ...transfer.extra), '工作人员权限已保存')}
      actions={<button type="button" className="btn btn--primary" disabled={busy || !transfer.ready || JSON.stringify(normalRoles(selected.roles)) === JSON.stringify(selected.originalRoles)} onClick={() => attempt(() => ddc.saveStaffPermissions(selected.user, normalRoles(selected.roles), selected.version, ...transfer.extra), '工作人员权限已保存')}>保存权限</button>}>
      {problem}
      <span className="mono muted small">{selected.user}</span>
      {transfer.notice}
      {!selected.roles.length && selected.originalRoles.length > 0 && <p className="muted small">撤销权限后仍保留报名记录；恢复参赛需在原报名中单独操作。</p>}
      <div className="row">{roles.map(([key, name]) => { const implied = key === 'hardwareOperator' && selected.roles.includes('hardwareManager'); return <label className="check" key={key}><input type="checkbox" disabled={busy || implied} checked={selected.roles.includes(key) || implied} onChange={e => setSelected(s => ({ ...s, roles: e.target.checked ? roles.map(([r]) => r).filter(r => r === key || s.roles.includes(r)) : s.roles.filter(r => r !== key) }))} /><span>{name}</span></label> })}</div>
    </Modal>}
    <ConfirmDialog open={!!removing} title={`删除工作人员身份 · ${personName(removing?.name) || removing?.user || ''}`} confirmLabel="删除" tone="danger" busy={busy}
      onConfirm={async () => { const person = removing; if (await attempt(() => ddc.removeStaff(person.user, person.version, { publicMessage: publicMessage.trim() }), '工作人员身份已删除')) onRemoved?.(person) }} onCancel={closeRemoval}>
      {problem}
      <p>删除该工作人员身份及全部工作权限，原报名记录保留。</p>
      <label className="field">通知内容<textarea className="textarea" aria-label="通知内容" value={publicMessage} maxLength={1000} onChange={e => setPublicMessage(e.target.value)} placeholder="留空则发送默认通知" /></label>
    </ConfirmDialog>
  </>
}
