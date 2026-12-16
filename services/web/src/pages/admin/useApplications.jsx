import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import * as ddc from '../../lib/ddc'
import { REVIEW_TABS } from './reviewFilters'
import NumberedPager from './NumberedPager'

export const PAGE_SIZE = 20

// Totals for the 报名审核 tabs and, for the pending queue, how the opinions stack up. One request,
// refreshed with the list (not before it first loads).
export function useReviewCounts(q, data, referral, stage, suggestion, myReview) {
  const counts = useCounts(ddc.applicationCounts, q, data, { ...(referral ? { referral } : {}), ...(stage ? { stage } : {}), ...(suggestion ? {suggestion}: {}), ...(myReview ? {myReview}: {}) })
  return counts ? {
    tabs: Object.fromEntries(REVIEW_TABS.map(({ key, status, stage: tabStage }) => [key, !key ? counts.total : tabStage ? (tabStage === 'review' ? counts.stage.review ?? (counts.stage.initial || 0) + (counts.stage.interview || 0) : counts.stage[tabStage]) : counts.status[status] || 0])),
    suggestion: counts.suggestion || {},
    consensus: counts.consensus || {},
    verdict: counts.verdict || {},
    breakdown: counts.breakdown || {},
    opinion: counts.opinion || {},
  } : null
}

// GET …/counts for the search q, once the list has data and again whenever it reloads.
export function useCounts(read, q, data, params = {}) {
  const [counts, setCounts] = useState(null)
  const seq = useRef(0)
  const { referral, stage, suggestion, myReview } = params
  useEffect(() => {
    if (!data) return
    const n = ++seq.current
    Promise.resolve().then(() => read({ q, ...(referral ? { referral } : {}), ...(stage ? { stage } : {}), ...(suggestion ? {suggestion}: {}), ...(myReview ? {myReview}: {}) })).then(r => { if (n === seq.current) setCounts(r || null) }, () => { if (n === seq.current) setCounts(null) })
  }, [read, q, data, referral, stage, suggestion, myReview])
  return counts
}

// Loads one page of GET /applications for the given filters; stale responses are dropped.
export function useApplications({ status, stage, q, page, referral, opinion, verdict, agreement, suggestion, consensus, sort, myReview }, scope = 'applications') {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)

  const load = useCallback(async () => {
    const n = ++seq.current
    setLoading(true)
    try {
      const r = await (scope === 'checkin' ? ddc.checkInApplications : ddc.applications)({
        status, stage, q, page, limit: PAGE_SIZE,
        ...(referral ? { referral } : {}), ...(opinion ? { opinion } : {}),
        ...(myReview ? {myReview}:{}),
        ...(suggestion ? {suggestion}:{}), ...(consensus ? {consensus}:{}), ...(verdict ? { verdict } : {}), ...(agreement ? { agreement } : {}), ...(sort ? { sort } : {}),
      })
      if (n === seq.current) { setData(r); setError(null) }
      return r
    } catch (e) {
      if (n === seq.current) setError(e)
      return null
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }, [status, stage, q, page, referral, opinion, verdict, agreement, suggestion, consensus, sort, myReview, scope])

  useEffect(() => { load() }, [load])

  return { data, error, loading, reload: load }
}

// List filters live in the URL so they survive reloads and back/forward. Changes start
// from the URL as it is now, not from the last render: two quick changes (a tab click,
// then the debounced search) must not undo each other. Any change but paging resets the page.
export function useFilterParams() {
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  latest.current = params
  const update = useCallback(changes => {
    const next = new URLSearchParams(latest.current)
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k)
    if ('status' in changes || 'stage' in changes) for (const key of ['opinion','verdict','agreement','suggestion','consensus','sort']) next.delete(key)
    if (!('page' in changes)) next.delete('page')
    latest.current = next
    setParams(next)
  }, [setParams])
  return [params, update]
}

export function Pager({ pagination, onPage, direct = false, loading = false }) {
  if (direct) return <NumberedPager pagination={pagination} onPage={onPage} loading={loading} />
  if (!pagination) return null
  // An empty first page has nothing to page through: no controls at all.
  if (pagination.total === 0 && pagination.page <= 1) return null
  const pages = Math.max(1, Math.ceil(pagination.total / pagination.limit))
  // A single page keeps the total count but both buttons would be dead. Past page 1 they
  // stay so a stale page number can still go back.
  const showButtons = pagination.page > 1 || pagination.hasMore || pages > 1
  return (
    <div className="table-foot">
      <span>共 {pagination.total} 条 · 第 {pagination.page} / {pages} 页</span>
      {showButtons && <div className="row">
        <button type="button" className="btn btn--ghost btn--sm" disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>上一页</button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={!pagination.hasMore} onClick={() => onPage(pagination.page + 1)}>下一页</button>
      </div>}
    </div>
  )
}

// Search box that applies the query after typing pauses, or on Enter.
export function SearchBox({ value, onChange, placeholder, label = placeholder }) {
  const [text, setText] = useState(value || '')
  useEffect(() => { setText(value || '') }, [value])
  useEffect(() => {
    if (text.trim() === (value || '')) return
    const t = setTimeout(() => onChange(text.trim()), 400)
    return () => clearTimeout(t)
  }, [text, value, onChange])
  return (
    <form role="search" className="search" onSubmit={e => { e.preventDefault(); onChange(text.trim()) }}>
      <input className="input" type="search" value={text} maxLength={100} placeholder={placeholder} aria-label={label} onChange={e => setText(e.target.value)} />
    </form>
  )
}
