import { useEffect, useRef, useState } from 'react'

const number = value => value.toLocaleString('zh-CN')
export default function TrafficChart({ daily = [] }) {
  const container = useRef(null), [width, setWidth] = useState(960)
  const [selection, setSelection] = useState(Math.max(0, daily.length - 1))
  useEffect(() => {
    const measure = () => { const size = container.current?.getBoundingClientRect().width; if (size >= 200) setWidth(size) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure); observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  if (!daily.length) return null
  const selected = Math.min(selection, daily.length - 1), day = daily[selected]
  const height = 280, left = 44, right = width - 16, top = 18, bottom = height - 36
  const maximum = Math.max(4, ...daily.map(p => Math.max(p.pageViews, p.visitors)))
  const factor = 10 ** Math.floor(Math.log10(maximum / 4))
  const step = [1, 2, 5, 10].find(n => n >= maximum / 4 / factor) * factor
  const ceiling = Math.ceil(maximum / step) * step
  const x = i => daily.length === 1 ? (left + right) / 2 : left + i * (right - left) / (daily.length - 1)
  const y = value => bottom - value / ceiling * (bottom - top)
  const ticks = Array.from({ length: ceiling / step + 1 }, (_, i) => i * step)
  const labelCount = Math.min(daily.length, width < 540 ? 3 : 6)
  const labels = [...new Set(Array.from({ length: labelCount }, (_, i) => labelCount === 1 ? 0 : Math.round(i * (daily.length - 1) / (labelCount - 1))))]
  const move = e => {
    const bounds = container.current.getBoundingClientRect()
    if (!bounds.width) return
    const localX = (e.clientX - bounds.left) / bounds.width * width
    setSelection(Math.max(0, Math.min(daily.length - 1, Math.round((localX - left) / (right - left) * (daily.length - 1)))))
  }
  const keyboard = e => {
    const next = { ArrowLeft: Math.max(0, selected - 1), ArrowRight: Math.min(daily.length - 1, selected + 1), Home: 0, End: daily.length - 1 }[e.key]
    if (next !== undefined) { e.preventDefault(); setSelection(next) }
  }
  return <div className="traffic-chart">
    <output className="traffic-chart__readout" aria-label="当日访问" aria-live="polite"><time dateTime={day.date}>{day.date.replaceAll('-', '/')}</time>
      <span><i className="traffic-dot traffic-dot--pv" />PV <b>{number(day.pageViews)}</b></span><span><i className="traffic-dot traffic-dot--uv" />UV <b>{number(day.visitors)}</b></span>
    </output>
    <div ref={container} className="traffic-chart__plot" role="slider" tabIndex={0} aria-label="选择统计日期" aria-valuemin={1} aria-valuemax={daily.length} aria-valuenow={selected + 1}
      aria-valuetext={`${day.date}，PV ${day.pageViews}，UV ${day.visitors}`} onKeyDown={keyboard} onPointerMove={move} onPointerDown={move}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label="每日 PV 与 UV 趋势">
        {ticks.map(value => <g key={value}><line className="traffic-chart__grid" x1={left} x2={right} y1={y(value)} y2={y(value)} /><text x={left - 12} y={y(value) + 4} textAnchor="end">{number(value)}</text></g>)}
        {labels.map(i => <text key={i} x={x(i)} y={height - 8} textAnchor={i === 0 && daily.length > 1 ? 'start' : i === daily.length - 1 && daily.length > 1 ? 'end' : 'middle'}>{daily[i].date.slice(5).replace('-', '/')}</text>)}
        <polyline className="traffic-chart__line traffic-chart__line--pv" points={daily.map((p, i) => `${x(i)},${y(p.pageViews)}`).join(' ')} />
        <polyline className="traffic-chart__line traffic-chart__line--uv" points={daily.map((p, i) => `${x(i)},${y(p.visitors)}`).join(' ')} />
        <line className="traffic-chart__cursor" x1={x(selected)} x2={x(selected)} y1={top} y2={bottom} />
        <circle className="traffic-chart__point traffic-chart__point--pv" cx={x(selected)} cy={y(day.pageViews)} r="4" />
        <circle className="traffic-chart__point traffic-chart__point--uv" cx={x(selected)} cy={y(day.visitors)} r="4" />
      </svg>
    </div>
  </div>
}
