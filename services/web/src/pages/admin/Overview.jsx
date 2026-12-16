import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Loading } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { formatClock } from '../../lib/format'
import { PUBLISHED_TONE, ROUND_LABEL, ROUND_TONE, tone } from '../../lib/tones'

// Refreshed every minute while the tab is visible, and at once when it comes back.
export const REFRESH_MS = 60000
const percent = (done, total) => (total ? Math.round((done / total) * 100) : 0)

// A headline figure: label, the number, and one line or a bar beneath it.
function Kpi({ label, value, of, to, children }) {
  return (
    <Link className="ov-kpi" to={to}>
      <span className="ov-kpi__label">{label}</span>
      <span className="ov-kpi__value"><b className="num">{value}</b>{of !== undefined && <span className="num"> / {of}</span>}</span>
      <span className="ov-kpi__sub">{children}</span>
    </Link>
  )
}

const Bar = ({ label, done, total }) => (
  <span className="ov-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><span style={{ width: `${percent(done, total)}%` }} /></span>
)

// A titled panel in the table style: header band, then rows.
function Panel({ title, count, to, children, className = '' }) {
  return (
    <section className={`card card--flush ov-panel ${className}`} aria-label={title}>
      <div className="ov-panel__head"><h2 className="card__title">{title}</h2>{count !== undefined && <em className="num">{count}</em>}<span className="toolbar__spacer" />{to && <Link className="small ov-panel__more" to={to}>查看 ›</Link>}</div>
      {children}
    </section>
  )
}

// One figure per row; zeros recede, numbers that need someone take the accent.
function Row({ to, label, value, tone, attention, children }) {
  const cls = ['ov-row', !value && !children && 'is-zero', attention && value > 0 && 'is-attention'].filter(Boolean).join(' ')
  return (
    <Link className={cls} to={to}>
      <span className="ov-row__label">{tone && <i className={`ov-dot ov-dot--${tone}`} aria-hidden="true" />}{label}</span>
      {children || <b className="num ov-row__value">{value}</b>}
      <span className="ov-row__chev" aria-hidden="true">›</span>
    </Link>
  )
}

export default function Overview() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [updatedAt, setUpdatedAt] = useState(null)
  const load = useCallback(() => ddc.overview().then(d => { setData(d); setError(null); setUpdatedAt(new Date()) }, setError), [])
  useEffect(() => {
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, REFRESH_MS)
    const onVisible = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [load])
  if (error && !data) return <Page wide><Alert tone="danger" title="无法加载总览" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  if (!data) return <Page wide><Loading /></Page>
  const { applications: a, teams: t, hardware: h, judging: j, members: m } = data
  const initial = Math.max(0, a.pending - a.waitlist)
  const participants = a.confirmed + a.checkedIn
  // Every submitted application, by where it stands; the bar and the legend share colours.
  // Colours come in families: orange still to review, violet admitted, green taking part, red and grey out.
  // Numbers that need someone are highlighted in their own panel; there is no separate 待处理 list.
  const funnel = [
    ['待审核', initial, '/admin/applications?status=pending&stage=review', 'warn', true],
    ['候补', a.waitlist, '/admin/applications?status=pending&stage=waitlist', 'muted'],
    ['已录取 · 待确认', a.accepted, '/admin/applications?status=accepted', 'violet'],
    ['已确认参赛', a.confirmed, '/admin/applications?status=confirmed', 'ok-light'],
    ['已签到', a.checkedIn, '/admin/applications?status=checkedIn', 'ok'],
    ['未通过', a.rejected, '/admin/applications?status=rejected', 'danger'],
    ['已放弃', a.cancelled, '/admin/applications?status=cancelled', 'dim'],
  ]
  const round = r => <span className={`badge badge--${tone(ROUND_TONE, j[r].status)}`}>{ROUND_LABEL[j[r].status] || j[r].status}</span>
  return (
    <Page wide className="ov">
      <div className="page-head"><div><h1 className="ui-h2">总览</h1></div>
        <div className="row ov-updated">{updatedAt && <span className="muted small num">更新于 {formatClock(updatedAt)}</span>}<button type="button" className="btn btn--ghost btn--sm" onClick={load}>刷新</button></div></div>
      {error && <Alert tone="warn" title="刷新失败，显示的是上次的数据">{errorMessage(error)}</Alert>}

      <section className="card card--flush ov-kpis" aria-label="关键指标">
        <Kpi label="报名" value={a.total} to="/admin/applications"><span>待审核 <b className="num">{initial}</b> · 已确认 <b className="num">{participants}</b></span></Kpi>
        <Kpi label="现场签到" value={a.checkedIn} of={participants} to="/admin/check-in"><Bar label="签到进度" done={a.checkedIn} total={participants} /><span className="num">{percent(a.checkedIn, participants)}%</span></Kpi>
        <Kpi label="作品提交" value={t.submitted} of={t.total} to="/admin/teams?work=submitted"><Bar label="作品提交进度" done={t.submitted} total={t.total} /><span className="num">{percent(t.submitted, t.total)}%</span></Kpi>
        <Kpi label="设备在借" value={h.loaned} to="/admin/materials?tab=lending&state=loaned"><span>待领取 <b className="num">{h.reserved}</b> · 可借 <b className="num">{h.available}</b></span></Kpi>
      </section>

      <div className="ov-grid">
        <div className="ov-main">
          <Panel title="报名状态" count={a.total} to="/admin/applications">
            <div className="ov-stack" role="img" aria-label={funnel.filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join('，')}>
              {funnel.filter(([, n]) => n > 0).map(([label, n, , tone]) => <span key={label} className={`ov-fill--${tone}`} style={{ flexGrow: n }} />)}
            </div>
            <div className="ov-legend">{funnel.map(([label, n, to, tone, attention]) => <Row key={label} to={to} label={label} value={n} tone={tone} attention={attention} />)}</div>
          </Panel>
          <Panel title="团队与作品" count={t.total} to="/admin/teams">
            <Row to="/admin/teams?view=unteamed" label="未组队选手" value={t.unteamed} attention />
            <Row to="/admin/teams?stage=open" label="招募中" value={Math.max(0, t.total - t.locked)} />
            <Row to="/admin/teams?stage=locked" label="已锁定" value={t.locked} />
            <Row to="/admin/teams?work=submitted" label="作品已提交" value={t.submitted} />
            <Row to="/admin/teams?work=draft" label="作品草稿" value={t.drafts} />
            <Row to="/admin/teams?work=none" label="未创建作品" value={Math.max(0, t.total - t.submitted - t.drafts)} />
          </Panel>
        </div>
        <div className="ov-side">
          <Panel title="评审" to="/admin/judging">
            <Row to="/admin/judging?tab=prelim" label="初赛">{round('prelim')}<b className="num ov-row__value">{j.prelim.projects}<small> 件</small></b></Row>
            <Row to="/admin/judging?tab=results" label="结果公示"><span className={`badge badge--${PUBLISHED_TONE[!!j.published]}`}>{j.published ? '已公示' : '未公示'}</span></Row>
          </Panel>
          <Panel title="硬件实验室" to="/admin/materials">
            <Row to="/admin/materials?status=pending" label="待审批申请" value={h.pendingRequests} attention />
            <Row to="/admin/materials?tab=lending&state=reserved" label="待领取" value={h.reserved} />
            <Row to="/admin/materials?tab=lending&state=loaned" label="在借" value={h.loaned} />
            <Row to="/admin/materials?tab=assets&state=maintenance" label="维修中" value={h.maintenance} attention />
            <Row to="/admin/materials?tab=assets&state=lost" label="丢失" value={h.lost} attention />
          </Panel>
          <Panel title="成员与权限" to="/admin/members">
            <Row to="/admin/members?tab=organisers" label="组织方" value={m.organisers} />
            <Row to="/admin/members?tab=staff" label="工作人员" value={m.staff} />
            <Row to="/admin/members?tab=judges" label="评委" value={m.judges} />
            <Row to="/admin/members?tab=invites" label="待认领邀请" value={m.pendingInvitations} attention />
          </Panel>
        </div>
      </div>
    </Page>
  )
}
