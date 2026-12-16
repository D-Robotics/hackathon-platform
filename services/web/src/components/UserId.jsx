import { useState } from 'react'
export default function UserId({ value }) {
 const [message, setMessage] = useState('')
 return <div className="user-id"><span>平台 User ID</span><code>{value || '—'}</code><button type="button" className="btn btn--ghost btn--sm" disabled={!value} aria-label="复制 User ID" onClick={async () => { try { await navigator.clipboard.writeText(value); setMessage('已复制') } catch { setMessage('复制失败，请选中 ID 手动复制') } }}>复制</button><span role="status" className="muted small">{message}</span></div>
}
