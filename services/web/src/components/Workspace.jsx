import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { errorMessage } from '../lib/api'
import * as flow from '../lib/flow'
import { formatFull, personName } from '../lib/format'
import { MAX_TEAM, windowState } from '../lib/project'
import { Alert, Loading } from './ui'

// Team and project at a glance on "我的报名", once the applicant is accepted.
// Cards follow the V12 prototype module layout; numbers appear only when the
// API really has them.
export default function Workspace({ status, onState }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { flow.state().then(value => { setState(value); onState?.(value) }, setError) }, [status, onState])

  if (error) return <Alert tone="danger" title="无法加载参赛工作台">{errorMessage(error)}</Alert>
  if (!state) return <Loading />
  const team = state.myTeam, project = state.project, win = windowState(state.window)
  const published = project?.ddcPublicationStatus === 'published'
  const confirmed = ['confirmed','checkedIn'].includes(status)
  return (
    <section className="workspace-block" aria-labelledby="workspace-title">
      <div className="section-label">
        <h2 id="workspace-title">参赛工作台</h2>
        {team && <span className="muted">{team.name} · {team.isOwner ? '队长' : `队长 ${personName(team.ownerName)}`}</span>}
      </div>
      {!state.eligible && <Alert tone="info" title="确认参赛后开放组队和作品提交" />}
      {confirmed && <section className="workspace-next" aria-label="接下来">
        <span className="workspace-next__label">接下来</span>
        <h2>{!team ? '找到队友，一起准备作品。' : !project ? '团队已就位，开始准备作品。' : published ? '作品已提交，准备现场展示。' : '完善作品，准备提交。'}</h2>
        <div className="workspace-next__links">
          <Link to={!team ? '/team' : '/project'}><span>{!team ? '创建或加入团队' : published ? '查看已提交作品' : '编辑团队作品'}{team && <small>{win.text}</small>}</span><span aria-hidden="true">↗</span></Link>
          <Link to="/devices"><span>进入硬件实验室</span><span aria-hidden="true">↗</span></Link>
        </div>
      </section>}
      <div className="workspace-grid">
        <Link className="card workspace-card" to="/team">
          <div className="module-title"><h3>我的团队</h3>{team?.complete && <span className="badge badge--confirmed">已锁定</span>}</div>
          <p className="workspace-name">{team ? team.name : '还没有团队'}</p>
          <span className="small muted">{team
            ? `${team.count} / ${MAX_TEAM} 人 · ${team.isOwner ? '你是队长' : '队长 ' + personName(team.ownerName)}`
            : '创建团队，或申请加入已有团队'}</span>
          <div className="go">{team ? '管理团队' : '去组队'}<span>↗</span></div>
        </Link>
        {confirmed && <Link className="card workspace-card" to="/devices?tab=records">
          <div className="module-title"><h3>硬件实验室</h3></div>

          <div className="go">查看申请与借还<span>↗</span></div>
        </Link>}
        <Link className="card workspace-card" to="/project">
          <div className="module-title"><h3>我的作品</h3>{project && <span className={`badge ${published ? 'badge--confirmed' : 'badge--pending'}`}>{published ? '已提交' : '草稿'}</span>}</div>
          <p className="workspace-name">{project ? project.name : team ? '还没有作品草稿' : '组队后提交作品'}</p>
          {!project && <span className="small muted">{win.text}</span>}
          {project && state.window?.end && <span className="small muted">截止 {formatFull(state.window.end)}</span>}
          <div className="go">{team?.isOwner && win.open ? '编辑作品' : '查看作品'}<span>↗</span></div>
        </Link>
      </div>
    </section>
  )
}
