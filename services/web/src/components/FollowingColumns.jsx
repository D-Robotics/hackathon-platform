import { useLayoutEffect, useRef, useState } from 'react'

// Both columns stay in document flow. Only the shorter one follows the viewport.
export default function FollowingColumns({ children, className = '' }) {
  const root = useRef(null)
  const [following, setFollowing] = useState({ side: '', top: 112 })
  useLayoutEffect(() => {
    const columns = [...root.current.children]
    const measure = () => {
      const heights = columns.map(node => node.getBoundingClientRect().height)
      const side = window.innerWidth > 800 && heights.length === 2 && Math.abs(heights[0] - heights[1]) > 1
        ? (heights[0] < heights[1] ? 'left' : 'right') : ''
      const height = heights[side === 'left' ? 0 : 1] || 0
      // A tall column must scroll fully into view before following; no inner scrollbar.
      const top = Math.min(112, window.innerHeight - height - 24)
      setFollowing(previous => previous.side === side && previous.top === top ? previous : { side, top })
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    columns.forEach(node => observer?.observe(node))
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  return <div ref={root} className={`${className} following-columns`} data-following={following.side} style={{ '--following-top': `${following.top}px` }}>{children}</div>
}
