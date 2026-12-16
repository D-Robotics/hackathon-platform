import MemberDetail from './MemberDetail'
import PrivateMessageDialog from '../../components/PrivateMessageDialog'
import { createContext, useCallback, useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { Alert } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import * as judging from '../../lib/judging'
import { personName } from '../../lib/format'
import { SearchBox } from './useApplications'

// Building blocks shared by every section of 成员与权限, so the sections look and behave alike.

// One section inside the members card: its title, an optional action on the right, then the content.
// Sections in the same tab are divided by a line rather than drawn as separate cards. A tab with a
// single section leaves the title out (the tab already names it) and passes `label` for screen readers.
export function Section({ id, title, label, action, children }) {
  return (
    <section className="card-pad stack member-section" {...(title ? { 'aria-labelledby': id } : { 'aria-label': label })}>
      {(title || action) && <div className="row">{title && <h2 id={id} className="ui-h3">{title}</h2>}{action && <><span className="toolbar__spacer" />{action}</>}</div>}
      {children}
    </section>
  )
}

export const Note = ({ children }) => <p className="muted small">{children}</p>

// The judge group, picked with boxes like every other option list in the admin (one at a time):
// inviting a judge, adding one and changing a judge's group all use it.
export function GroupBoxes({ name, value, onChange, disabled = false }) {
  return (
    <fieldset className="field">
      <legend className="field__label">评委组</legend>
      <div className="row" role="radiogroup" aria-label="评委组">{judging.GROUPS.map(g => <label className="check" key={g}><input type="radio" name={name} checked={value === g} disabled={disabled} onChange={() => onChange(g)} /><span>{g} 组</span></label>)}</div>
    </fieldset>
  )
}

// Each tab's toolbar slot (members page): a tab's search field renders there, right of the tabs.
export const ToolbarSlots = createContext({})

// Finds accounts that have logged in at least once (account id or name), then hands
// the chosen one to `onPick`. The field sits in the tab's toolbar slot like the 选手 search
// (applies on pause or Enter, from two characters); the matches list below it in the panel.
export function AccountSearch({ label, slot, onPick }) {
  const target = useContext(ToolbarSlots)[slot]
  const [q, setQ] = useState('')
  // Matches with the query they answer, so 没有找到 shows only once that lookup has returned.
  const [found, setFound] = useState({ q: '', items: [] })
  const results = found.q === q ? found.items : []
  const [error, setError] = useState(null)
  const seq = useRef(0)
  const search = useCallback(async value => {
    const n = ++seq.current
    setQ(value); setError(null)
    if (value.length < 2) return
    try { const items = (await ddc.findStaffAccounts(value)).items; if (n === seq.current) setFound({ q: value, items }) } catch (e) { if (n === seq.current) setError(e) }
  }, [])
  const box = <SearchBox label={label} placeholder="平台 User ID 或姓名" value={q} onChange={search} />
  return <>
    {target ? createPortal(box, target) : box}
    {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
    {found.q === q && q.length >= 2 && !error && !results.length && <Note>未找到账号。</Note>}
    {!!results.length && <ul className="inbox">{results.map(r => <li key={r.user}>
      <span><b>{personName(r.name) || r.user}</b><br /><span className="muted small">{[r.email, r.user].filter(Boolean).join(' · ')}</span></span>
      <button type="button" className="btn btn--ghost btn--sm" aria-label={`选择 ${personName(r.name) || r.user}`} onClick={() => { seq.current++; setFound({ q: '', items: [] }); setQ(''); onPick(r) }}>选择</button>
    </li>)}</ul>}
  </>
}

// Name on top, email and account id beneath: the first column of every member table.
export const AccountCell = ({ person, onOpen }) => (
  <td className="member-account wrap"><div className="member-account__heading"><button type="button" className="member-name" onClick={onOpen}>{personName(person.name) || person.user}</button>{(person.registrationId || person.id) && <Link className="btn btn--ghost btn--sm member-application-link" to={`/admin/applications/${person.registrationId || person.id}`}>查看报名</Link>}</div><div className="muted small">{person.email ? `${person.email} · ` : ''}<span className="mono">{person.user}</span></div></td>
)

// rows: people; head: headers after 账号; cells(row): their cells; actions(row): buttons or null.
// Every member table shares one column layout: the person takes the free width, each further
// column MEMBER_COL and 操作 MEMBER_ACTIONS, so tables stacked in one tab line up column by column.
// `widths` overrides MEMBER_COL per column where the content needs more room (选手).
// On a phone the rows stack (table--stack): each cell shows its header as a label.
const MEMBER_COL = 168, MEMBER_ACTIONS = 232
// Without `actions` the 操作 column is left out, e.g. when the viewer may not delete anyone here.
export function MemberTable({ head, rows, rowKey = r => r.user, cells, actions, first, widths = [], actionsWidth = MEMBER_ACTIONS }) {
  const [selected, setSelected] = useState(null)
  const [messaging, setMessaging] = useState(null)
  return (
    <div className="table-wrap">
      <table className="table table--fixed table--stack member-table" style={{ '--member-min-width': `${220 + head.reduce((total, _, i) => total + (widths[i] || MEMBER_COL), 0) + (actions ? actionsWidth : 0)}px` }}>
        <colgroup><col />{head.map((h, i) => <col key={h} style={{ width: widths[i] || MEMBER_COL }} />)}{actions && <col style={{ width: actionsWidth }} />}</colgroup>
        <thead><tr><th>{first ? first[0] : '账号'}</th>{head.map(h => <th key={h}>{h}</th>)}{actions && <th className="actions">操作</th>}</tr></thead>
        <tbody>{rows.map(r => <tr key={rowKey(r)}>{first ? <td>{first[1](r)}</td> : <AccountCell person={r} onOpen={() => setSelected(r)} />}{cells(r).map((c, i) => <td key={i} className="wrap" data-label={head[i]}>{c}</td>)}{actions && <td className="actions">{actions(r)}</td>}</tr>)}</tbody>
      </table>
      {selected && <MemberDetail key={selected.user} person={selected} onClose={() => setSelected(null)} onMessage={() => { setMessaging(selected); setSelected(null) }} />}
      {messaging && <PrivateMessageDialog key={messaging.user} user={messaging.user} name={messaging.name} onClose={() => { setSelected(messaging); setMessaging(null) }} />}
    </div>
  )
}

export function organiserProblem(list, id) {
  if (!id) return '请填写账号 ID'
  if (id.length > 200) return '账号 ID 过长'
  if (list.includes(id)) return '已在名单中'
  if (list.length >= 50) return '最多 50 位组织者'
  return null
}
