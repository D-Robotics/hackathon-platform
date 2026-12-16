import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Alert, Empty, Loading, Modal } from './ui'
import ApplicationText from './ApplicationText'
import { Pager } from '../pages/admin/useApplications'
import { errorMessage, newIdempotencyKey } from '../lib/api'
import { formatFull, formatTime } from '../lib/format'
import * as flow from '../lib/flow'

export function useTeamInbox(enabled) {
 const [data, setData] = useState(null), [error, setError] = useState(null), [page, setPage] = useState(1)
 const generation = useRef(0)
 const refresh = useCallback(async () => {
  if (!enabled) return
  const n = ++generation.current
  try { const next = await flow.teamConversations({ page, limit: 20 }); if (n === generation.current) { setData(next); setError(null) } }
  catch (e) { if (n === generation.current) setError(e) }
 }, [enabled, page])
 useEffect(() => {
  if (!enabled) return
  refresh();const resume = () => { if (!document.hidden) refresh() }, timer = setInterval(resume, 5000)
  window.addEventListener('focus', resume);document.addEventListener('visibilitychange', resume)
  return () => { clearInterval(timer);generation.current++;window.removeEventListener('focus', resume);document.removeEventListener('visibilitychange', resume) }
 }, [enabled, refresh])
 return { data, error, page, setPage, refresh }
}

export function TeamMessageInbox({ inbox, onOpen }) {
 const { data, error, refresh, page, setPage } = inbox
 return <section className="card card--flush team-message-inbox" aria-label="组队消息">
  <div className="notifications__head"><h2 className="card__title">组队消息</h2><button type="button" className="btn btn--ghost btn--sm" onClick={refresh}>刷新消息</button></div>
  {error && <div className="notifications__body"><Alert tone="warn">{errorMessage(error)}</Alert></div>}
  {!data && !error && <Loading />}
  {data && !data.items.length && <Empty>还没有组队消息，可以到组队大厅联系队长。</Empty>}
  {!!data?.items?.length && <ul className="inbox team-conversation-list">{data.items.map(c => <li key={c.id}>
   <button type="button" className="team-conversation-row" onClick={() => onOpen(c.id)}>
    <span className="team-conversation-avatar" aria-hidden="true">{c.otherUser.name.slice(0, 1)}</span>
    <span className="team-conversation-copy"><span className="row"><b>{c.otherUser.name}</b><span className="muted small">{c.teamName}</span></span><span className="muted small team-conversation-preview">{c.readOnly ? `${c.readOnlyReason} · ` : ''}{c.lastMessage}</span></span>
    <span className="team-conversation-meta"><time className="muted small">{formatFull(c.updatedAt)}</time>{c.unread > 0 && <span className="team-message-count" aria-label={`${c.unread} 条未读`}>{c.unread}</span>}</span>
   </button>
  </li>)}</ul>}
  {data?.pagination?.total > 20 && <Pager pagination={{ ...data.pagination, page }} onPage={setPage} />}
 </section>
}

const merge = (old, next) => [...new Map([...old, ...next].map(m => [m.seq, m])).values()].sort((a, b) => a.seq - b.seq)

export function TeamConversationDialog({ id, onClose, onChanged, onContactCurrent }) {
 const [conversation, setConversation] = useState(null), [rows, setRows] = useState([]), [pagination, setPagination] = useState(null)
 const [drafts, setDrafts] = useState({}), [error, setError] = useState(null), [readError, setReadError] = useState(null)
 const [sending, setSending] = useState(false), [olderBusy, setOlderBusy] = useState(false), [atBottom, setAtBottom] = useState(true)
 const viewport = useRef(null), epoch = useRef(0), generation = useRef(0), readThrough = useRef(0), loadedThrough = useRef(0), pendingSend = useRef(null), busy = useRef(false), changed = useRef(onChanged)
 changed.current = onChanged
 const load = useCallback(async () => {
  const n = ++generation.current, current = epoch.current
  try {
   const previousLast = loadedThrough.current
   const next = await flow.conversationMessages(id, { limit: 50 })
   if (current !== epoch.current || n !== generation.current) return
   let incoming = next.messages, cursor = next.pagination
   // Bridge polling gaps before acknowledging a new page after backgrounding.
   while (previousLast && incoming.length && incoming[0].seq > previousLast + 1) {
    if (!cursor?.hasMore) throw new Error('部分消息暂未读取，请重试')
    const older = await flow.conversationMessages(id, { beforeSeq: cursor.nextBeforeSeq, limit: 50 })
    if (current !== epoch.current || n !== generation.current) return
    incoming = merge(older.messages, incoming);cursor = older.pagination
   }
   loadedThrough.current = Math.max(previousLast, incoming.at(-1)?.seq || 0)
   setConversation(next.conversation);setRows(old => merge(old, incoming));setPagination(old => old || next.pagination);setError(null)
  } catch (e) { if (current === epoch.current && n === generation.current) setError(e) }
 }, [id])
 useEffect(() => {
  epoch.current++;setConversation(null);setRows([]);setPagination(null);setAtBottom(true);readThrough.current = 0;loadedThrough.current = 0;setError(null);setReadError(null)
  load();const resume = () => { if (!document.hidden) load() }, timer = setInterval(resume, 5000)
  window.addEventListener('focus', resume);document.addEventListener('visibilitychange', resume)
  return () => { epoch.current++;generation.current++;clearInterval(timer);window.removeEventListener('focus', resume);document.removeEventListener('visibilitychange', resume) }
 }, [load])
 const lastSeq = rows.at(-1)?.seq || 0, body = drafts[id] || ''
 useLayoutEffect(() => { if (atBottom && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight }, [lastSeq, atBottom])
 useEffect(() => {
  if (!conversation || conversation.id !== id || !atBottom || document.hidden || !lastSeq || lastSeq <= readThrough.current) return
  const current = epoch.current, previous = readThrough.current;readThrough.current = lastSeq
  flow.readTeamConversation(id, lastSeq).then(() => { if (current === epoch.current) { setReadError(null);changed.current?.();window.dispatchEvent(new Event('ddc:notifications-changed')) } }).catch(e => { if (current === epoch.current) { readThrough.current = previous;setReadError(e) } })
 }, [conversation, id, lastSeq, atBottom])
 async function earlier() {
  if (!pagination?.hasMore || olderBusy) return
  const current = epoch.current, el = viewport.current, height = el?.scrollHeight || 0
  setOlderBusy(true);setAtBottom(false)
  try {
   const next = await flow.conversationMessages(id, { beforeSeq: pagination.nextBeforeSeq, limit: 50 })
   if (current !== epoch.current) return
   setRows(old => merge(next.messages, old));setPagination(next.pagination)
   requestAnimationFrame(() => { if (current === epoch.current && el) el.scrollTop += el.scrollHeight - height })
  } catch (e) { if (current === epoch.current) setError(e) }
  finally { if (current === epoch.current) setOlderBusy(false) }
 }
 async function send(e) {
  e.preventDefault();if (busy.current || !body.trim() || conversation?.readOnly) return
  busy.current = true;setSending(true);setError(null);const current = epoch.current
  try {
   const trimmed = body.trim()
   if (!pendingSend.current || pendingSend.current.body !== trimmed) pendingSend.current = { body: trimmed, key: newIdempotencyKey() }
   await flow.sendTeamMessage(id, trimmed, { key: pendingSend.current.key })
   if (current !== epoch.current) return
   pendingSend.current = null;setDrafts(old => ({ ...old, [id]: '' }));setAtBottom(true);await load();changed.current?.()
  } catch (e) { if (current === epoch.current) setError(e) }
  finally { busy.current = false;if (current === epoch.current) setSending(false) }
 }
 const composer = conversation && !conversation.readOnly ? <form className="team-chat-composer" onSubmit={send}>
  <textarea className="textarea" aria-label="消息内容" placeholder="聊聊项目方向、技能或合作想法" rows={2} maxLength={2000} value={body} disabled={sending} onChange={e => setDrafts(old => ({ ...old, [id]: e.target.value }))} />
  <div className="row"><span className="muted small">{body.length} / 2000</span><span className="toolbar__spacer" /><button className="btn btn--primary" type="submit" disabled={sending || !body.trim()}>{sending ? '发送中…' : '发送'}</button></div>
 </form> : conversation?.readOnlyReason.includes('队长已变更') ? <button type="button" className="btn btn--ghost" onClick={async () => { try { await onContactCurrent(conversation.teamId) } catch (e) { setError(e) } }}>联系现任队长</button> : <button type="button" className="btn btn--ghost" onClick={onClose}>关闭</button>
 return <Modal title={conversation ? `与 ${conversation.otherUser.name} 沟通` : '组队沟通'} className="team-chat-dialog" wide onClose={onClose} footer={composer}>
  {conversation && <p className="muted small team-chat-team">{conversation.teamName}</p>}
  {!conversation && !error && <Loading />}
  {error && <Alert tone="danger" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert>}
  {readError && <Alert tone="warn">已读状态暂未更新，下次打开会重新核对。</Alert>}
  {conversation?.readOnly && <Alert tone="info">{conversation.readOnlyReason}</Alert>}
  <div className="team-chat-history" ref={viewport} role="log" aria-label="聊天记录" aria-live="polite" onScroll={e => setAtBottom(e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60)}>
   {pagination?.hasMore && <div className="team-chat-earlier"><button type="button" className="btn btn--quiet btn--sm" disabled={olderBusy} onClick={earlier}>{olderBusy ? '读取中…' : '查看更早消息'}</button></div>}
   {conversation && !rows.length && <p className="muted small team-chat-empty">向 {conversation.otherUser.name} 打个招呼吧。</p>}
   {rows.map(m => <article key={m.id} className={`team-chat-message${m.isMine ? ' is-mine' : ''}`}><div className="team-chat-bubble"><ApplicationText>{m.body}</ApplicationText></div><time className="muted small" title={formatFull(m.createdAt)} dateTime={m.createdAt}>{formatTime(m.createdAt)}{m.isMine ? (m.readAt ? ' · 已读' : ' · 未读') : ''}</time></article>)}
  </div>
  {!atBottom && <button type="button" className="btn btn--quiet btn--sm team-chat-latest" onClick={() => { setAtBottom(true);if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight }}>回到最新</button>}
 </Modal>
}
