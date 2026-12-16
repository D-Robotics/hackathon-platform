import { Link } from 'react-router'
import GroupQr from './GroupQr'
import ApplicationText from './ApplicationText'
import ConfirmedGroupDialog from './ConfirmedGroup'
import { useCallback, useEffect, useState } from 'react'
import { Alert, Empty, Loading, Modal } from './ui'
import { Icon } from './ReferenceVisuals'
import { errorMessage } from '../lib/api'
import { formatFull } from '../lib/format'
import * as ddc from '../lib/ddc'
import { SITE_PATH } from '../lib/config'

// A notification may carry an image (the topic group's QR) and a link to open it. Paths are stored
// without the environment prefix so the same notice reads correctly on the event site and on /dev.
const media = path => (/^https?:/i.test(path) ? path : SITE_PATH + path)

export default function Notifications({ onChange = () => {}, title = '站内通知', refreshKey }) {
  const [data, setData] = useState(null), [error, setError] = useState(null)
  const [busy, setBusy] = useState(false), [filter, setFilter] = useState('all'), [limit, setLimit] = useState(20)
  const [opened, setOpened] = useState(null)
  const [confirmedGroupOpen, setConfirmedGroupOpen] = useState(false)
  const [readError, setReadError] = useState(null)
  const load = useCallback(async () => {
    try { setData(await ddc.notifications({ limit, ...(filter === 'unread' ? { unread: true } : {}) })); setError(null) } catch (e) { setError(e) }
  }, [limit, filter])
  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => { const resume = () => { if (!document.hidden) load() }; window.addEventListener('focus', resume); document.addEventListener('visibilitychange', resume); return () => { window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume) } }, [load])
  async function read(ids) {
    setBusy(true); setError(null); setReadError(null)
    try { for (const id of ids) await ddc.readNotification(id); await load(); onChange() }
    catch (e) { await load(); setError(e); setReadError({ ids, error: e }); onChange() }
    finally { setBusy(false) }
  }
  const items = (data?.notifications || []).filter(n => filter !== 'unread' || !n.read)
  const unread = (data?.notifications || []).filter(n => !n.read)
  const openedError = readError?.ids.includes(opened?._id) ? readError.error : null
  return <section className="card card--flush notifications message-center" id="messages" aria-label={title}>
    <div className="notifications__head"><div><h2 className="card__title">{title}</h2></div><span className="message-unread">{data ? `${data.unread || 0} 条未读` : '读取中'}</span></div>
    <div className="message-tools"><div className="message-filters" role="group" aria-label="消息筛选"><button className="btn btn--quiet btn--sm" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部</button><button className="btn btn--quiet btn--sm" aria-pressed={filter === 'unread'} onClick={() => setFilter('unread')}>未读</button></div><button className="btn btn--quiet btn--sm" disabled={busy || !unread.length} onClick={() => read(unread.map(n => n._id))}>本页标为已读</button></div>
    {error && <div className="notifications__body"><Alert tone="danger" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></div>}
    {!data && !error && <Loading />}
    {data && !items.length && <Empty mark={<Icon name="bell" />} title={filter === 'unread' ? '暂无未读消息' : '暂无消息'} />}
    <ul className="message-list">{items.map(n => <li key={n._id} className={n.read ? '' : 'is-unread'}><span className="message-icon"><Icon name="bell" /></span><div className="message-content"><div className="message-title"><h3>{n.title}</h3><span className="small muted">{n.read ? '已读' : '未读'}</span></div>{n.body && n.body !== n.title && <p className={`prewrap${n.type === 'message.direct' ? ' private-message-preview' : ''}`}>{['application.accepted','application.rejected','application.waitlist'].includes(n.type) ? <ApplicationText>{n.body}</ApplicationText> : n.body}</p>}
{n.type === 'application.accepted' && n.qrLink && <GroupQr link={n.qrLink} />}
{n.image && <a className="message-qr" href={n.link ? n.link : media(n.image)} target="_blank" rel="noopener noreferrer"><img src={media(n.image)} alt="黑客松话题群二维码" width="148" height="148" loading="lazy" /></a>}
{n.type?.startsWith('team.') && <div className="message-actions"><Link className="btn btn--ghost btn--sm" to={n.type === 'team.message' && n.conversationId ? `/team?chat=${encodeURIComponent(n.conversationId)}` : '/team'}>{n.type === 'team.message' && n.conversationId ? '查看对话' : '查看团队'}</Link></div>}
{n.type === 'application.confirmed' && <div className="message-actions"><button type="button" className="btn btn--primary btn--sm" onClick={() => setConfirmedGroupOpen(true)}>加入正式选手通知群</button></div>}
{n.link && <div className="message-actions"><a className="btn btn--ghost btn--sm" href={n.link} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a></div>}<div className="message-footer">{n.senderName && <span>{n.senderName}</span>}<time>{formatFull(n.createdAt)}</time>{n.type === 'message.direct' ? <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setReadError(null); setOpened(n); if (!n.read) read([n._id]) }}>查看私信</button> : !n.read && <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => read([n._id])}>标为已读</button>}</div></div></li>)}</ul>
    {data?.pagination?.hasMore && limit < 200 && <div className="table-foot"><span>已加载 {data.notifications.length} / {data.pagination.total} 条</span><button type="button" className="btn btn--ghost btn--sm" onClick={() => setLimit(l => Math.min(200, l + 20))}>显示更多</button></div>}
    <ConfirmedGroupDialog open={confirmedGroupOpen} onClose={() => setConfirmedGroupOpen(false)} />
    {opened && <Modal wide className="private-message-view" title="组织方私信" onClose={() => setOpened(null)}><div className="stack"><p className="muted small">{opened.senderName || '组织方'} · {formatFull(opened.createdAt)}</p><p className="prewrap">{opened.body}</p>{openedError && <Alert tone="warn" title="已读状态未更新" action={<button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => read([opened._id])}>重试</button>}>{errorMessage(openedError)}</Alert>}</div></Modal>}
  </section>
}
