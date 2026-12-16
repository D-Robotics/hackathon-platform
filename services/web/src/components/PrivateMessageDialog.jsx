import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Field, Loading, Modal, useToast } from './ui'
import { errorMessage, newIdempotencyKey } from '../lib/api'
import { formatFull, personName } from '../lib/format'
import * as ddc from '../lib/ddc'
import { Pager } from '../pages/admin/useApplications'

export default function PrivateMessageDialog({ user, name, onClose }) {
 const toast = useToast(), pending = useRef(null), sequence = useRef(0)
 const [body, setBody] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null)
 const [history, setHistory] = useState(null), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(null)
 const [page, setPage] = useState(1), [revision, setRevision] = useState(0)
 const load = useCallback(async () => {
  const request = ++sequence.current; setLoading(true)
  try { const data = await ddc.privateMessages(user, { page, limit: 20 }); if (request === sequence.current) { setHistory(data); setLoadError(null) } }
  catch (e) { if (request === sequence.current) setLoadError(e) }
  finally { if (request === sequence.current) setLoading(false) }
 }, [user, page])
 useEffect(() => { load(); const resume = () => { if (!document.hidden) load() }; window.addEventListener('focus', resume); return () => { sequence.current++; window.removeEventListener('focus', resume) } }, [load, revision])
 async function send(e) {
  e?.preventDefault()
  const value = body.trim()
  if (busy || !value || value.length > 2000) return
  if (!pending.current || pending.current.user !== user || pending.current.body !== value) pending.current = { user, body: value, key: newIdempotencyKey() }
  setBusy(true); setError(null)
  try {
   await ddc.sendPrivateMessage(user, value, pending.current.key)
   pending.current = null; setBody(''); setPage(1); setRevision(v => v + 1); toast('私信已发送')
  } catch (e) { setError(e) } finally { setBusy(false) }
 }
 return <Modal wide className="private-message-dialog" title={`私信 · ${personName(name) || user}`} onClose={onClose} busy={busy} dirty={!!body.trim()}
  actions={<button type="submit" form="participant-message-form" className="btn btn--primary" disabled={busy || !body.trim() || body.length > 2000}>{busy ? '发送中…' : '发送私信'}</button>}>
  {error && <Alert tone="danger" title="私信未发送">{errorMessage(error)}</Alert>}
  <form id="participant-message-form" onSubmit={send}>
   <Field label="消息内容" required count={body.length} max={2000}><textarea className="textarea" aria-label="消息内容" autoFocus rows={4} maxLength={2000} value={body} disabled={busy} onChange={e => setBody(e.target.value)} /></Field>
  </form>
  <section className="stack-sm" aria-label="发送记录">
   <div className="row"><h4 className="ui-h3">发送记录</h4><span className="toolbar__spacer" /><button type="button" className="btn btn--quiet btn--sm" aria-label="刷新发送记录" disabled={loading || busy} onClick={load}>刷新</button></div>
   {loadError && <Alert tone="warn" title="发送记录暂不可用" action={<button type="button" className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(loadError)}</Alert>}
   {!history && loading && <Loading />}
   {history && !history.messages.length && <p className="muted small">还没有发送记录。</p>}
   {!!history?.messages.length && <div className="card card--flush"><ul className="message-list">{history.messages.map(m => <li key={m._id}><div className="message-content"><div className="message-title"><strong>{m.senderName || '组织方'}</strong><span className={`badge badge--${m.read ? 'confirmed' : 'draft'}`}>{m.read ? '已读' : '未读'}</span></div><p className="prewrap">{m.body}</p><div className="message-footer"><time>{formatFull(m.createdAt)}</time>{m.readAt && <span>已读于 {formatFull(m.readAt)}</span>}</div></div></li>)}</ul></div>}
   {history?.pagination?.total > 20 && <Pager pagination={history.pagination} onPage={setPage} />}
  </section>
 </Modal>
}
