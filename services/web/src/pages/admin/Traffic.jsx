import { useEffect, useState } from 'react'
import { Page } from '../../components/Shell'
import { Alert, Field, Loading } from '../../components/ui'
import { Icon } from '../../components/ReferenceVisuals'
import { errorMessage } from '../../lib/api'
import { formatFull } from '../../lib/format'
import * as ddc from '../../lib/ddc'
import TrafficChart from './TrafficChart'
import '../../styles/traffic.css'

const dateLabel = value => value.replaceAll('-', '/')
function presetRange(preset) {
  if (preset === 'all') return {}
  const to = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  const days = preset === 'month' ? 30 : preset === 'today' ? 1 : 7
  return { from: new Date(Date.parse(to) - (days - 1) * 86400000).toISOString().slice(0, 10), to }
}

export default function Traffic() {
  const [preset, setPreset] = useState('week'), [params, setParams] = useState(() => presetRange('week'))
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [data, setData] = useState(null), [error, setError] = useState(null), [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true); setError(null); setData(null)
    ddc.trafficStatistics(params).then(r => { if (live) setData(r) }, e => { if (live) setError(e) }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [params])
  const refresh = () => setParams(preset === 'custom' ? { ...params } : presetRange(preset))
  const days = from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 : 0
  const valid = days > 0 && days <= 180
  const changePreset = value => {
    setPreset(value)
    if (value === 'custom') { setFrom(params.from || data?.range.from || ''); setTo(params.to || data?.range.to || '') }
    else setParams(presetRange(value))
  }
  return <Page wide className="traffic-page">
    <header className="page-head">
      <div><h1 className="ui-h2">访问统计</h1><p className="muted small">全站访问 · 北京时间</p></div>
      <button type="button" className="btn btn--ghost btn--sm" aria-label="刷新统计" disabled={loading} onClick={refresh}><Icon name="refresh" size={16} />刷新</button>
    </header>
    <form className="traffic-filters" onSubmit={e => { e.preventDefault(); if (valid) setParams({ from, to }) }}>
      <Field label="统计时间"><select className="select" aria-label="统计时间" value={preset} onChange={e => changePreset(e.target.value)}>
        <option value="week">近 7 天</option><option value="month">近 30 天</option><option value="today">今天</option><option value="all">全部时间</option><option value="custom">自定义</option>
      </select></Field>
      {preset === 'custom' && <>
        <Field label="开始日期"><input className="input" type="date" aria-label="开始日期" value={from} max={to || undefined} required onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="结束日期"><input className="input" type="date" aria-label="结束日期" value={to} min={from || undefined} required onChange={e => setTo(e.target.value)} /></Field>
        <button className="btn btn--primary btn--sm" type="submit" disabled={!valid || loading}>查询</button>
        {days > 180 && <span className="danger small">最多选择 180 天</span>}
      </>}
      {data && <span className="traffic-range muted small">{dateLabel(data.range.from)} — {dateLabel(data.range.to)}</span>}
    </form>
    {error && <Alert tone="warn" title="无法加载访问统计" action={<button type="button" className="btn btn--ghost btn--sm" onClick={refresh}>重试</button>}>{errorMessage(error)}</Alert>}
    {loading && <Loading />}
    {data && <>
      <section className="card traffic-report" aria-label="访问趋势">
        <div className="traffic-report__head">
          <section className="traffic-kpis" aria-label="访问总量"><dl>
            <div><dt><i className="traffic-dot traffic-dot--pv" />浏览 PV</dt><dd>{data.pageViews.toLocaleString('zh-CN')}</dd></div>
            <div title="所选时间内，按浏览器去重"><dt><i className="traffic-dot traffic-dot--uv" />访客 UV</dt><dd>{data.visitors.toLocaleString('zh-CN')}</dd></div>
          </dl></section>
          <span className="muted small">每日趋势</span>
        </div>
        <TrafficChart key={`${data.range.from}:${data.range.to}:${data.updatedAt}`} daily={data.daily} />
        {data.pageViews === 0 && <p className="traffic-empty muted small">所选日期暂无访问记录</p>}
      </section>
      <section className="card card--flush" aria-labelledby="traffic-pages-title">
        <div className="card__head"><h2 className="card__title" id="traffic-pages-title">页面明细</h2></div>
        <table className="traffic-table" aria-label="页面访问明细"><thead><tr><th scope="col">页面</th><th scope="col">浏览 PV</th><th scope="col">访客 UV</th></tr></thead><tbody>
          {data.pages.map(p => <tr key={p.path}><th scope="row">{p.title}</th><td>{p.pageViews.toLocaleString('zh-CN')}</td><td>{p.visitors.toLocaleString('zh-CN')}</td></tr>)}
        </tbody></table>
      </section>
      <details className="card card--flush traffic-daily"><summary>每日数据</summary>
        <table className="traffic-table" aria-label="每日访问数据"><thead><tr><th scope="col">日期</th><th scope="col">浏览 PV</th><th scope="col">访客 UV</th></tr></thead><tbody>
          {data.daily.map(day => <tr key={day.date}><th scope="row">{dateLabel(day.date)}</th><td>{day.pageViews.toLocaleString('zh-CN')}</td><td>{day.visitors.toLocaleString('zh-CN')}</td></tr>)}
        </tbody></table>
      </details>
      <p className="traffic-updated muted small">更新于 {formatFull(data.updatedAt)}</p>
    </>}
  </Page>
}
