import { useEffect, useState } from 'react'
import './review-navigation.css'

export default function NumberedPager({ pagination, onPage, loading }) {
  const [target, setTarget] = useState('')
  const page = pagination?.page || 1
  const pages = Math.max(1, Math.ceil((pagination?.total || 0) / (pagination?.limit || 20)))
  useEffect(() => { setTarget('') }, [page])
  if (!pagination || (pagination.total === 0 && page <= 1)) return null

  const number = Number(target)
  const canJump = target.trim() !== '' && Number.isInteger(number) && number >= 1 && number <= pages && number !== page && !loading
  const go = next => {
    if (!loading && Number.isInteger(next) && next >= 1 && next <= pages && next !== page) onPage(next)
  }
  const visible = [...new Set([1, pages, page - 1, page, page + 1, ...(page <= 3 ? [2, 3] : []), ...(page >= pages - 2 ? [pages - 2, pages - 1] : [])])]
    .filter(n => n >= 1 && n <= pages).sort((a, b) => a - b)
  const tokens = visible.flatMap((n, i) => i && n - visible[i - 1] > 1 ? ['gap-' + n, n] : [n])

  return <div className="table-foot numbered-pager">
    <span className="numbered-pager__count" role="status">共 {pagination.total} 条 · 第 {page} / {pages} 页</span>
    {(pages > 1 || page > 1) && <div className="row numbered-pager__controls">
      <nav className="numbered-pager__pages" aria-label="报名列表分页">
        <button type="button" className="numbered-pager__step" aria-label="上一页" disabled={loading || page <= 1} onClick={() => go(page - 1)}><span aria-hidden="true">‹</span><span className="numbered-pager__step-label">上一页</span></button>
        {tokens.map(n => typeof n === 'string'
          ? <span key={n} className="numbered-pager__gap" aria-hidden="true">…</span>
          : <button key={n} type="button" className={`numbered-pager__number${n !== 1 && n !== page && n !== pages ? ' numbered-pager__neighbor' : ''}`} aria-label={`第 ${n} 页`} aria-current={n === page ? 'page' : undefined} disabled={loading} onClick={() => go(n)}>{n}</button>)}
        <button type="button" className="numbered-pager__step" aria-label="下一页" disabled={loading || page >= pages} onClick={() => go(page + 1)}><span className="numbered-pager__step-label">下一页</span><span aria-hidden="true">›</span></button>
      </nav>
      <form className="numbered-pager__jump" onSubmit={e => { e.preventDefault(); if (canJump) go(number) }}>
        <label>前往 <input type="number" min="1" max={pages} step="1" inputMode="numeric" aria-label="跳转到页码" value={target} disabled={loading} onChange={e => setTarget(e.target.value)} /> 页</label>
        <button type="submit" disabled={!canJump}>跳转</button>
      </form>
    </div>}
  </div>
}
