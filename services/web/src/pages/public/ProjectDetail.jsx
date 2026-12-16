import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { Page } from '../../components/Shell'
import { BoothBadge } from '../../components/Booth'
import { Alert, Loading } from '../../components/ui'
import { ProjectCover, ProjectPlatforms } from '../../components/ProjectCard'
import ProjectReadme from '../../components/ProjectReadme'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'

export default function ProjectDetail() {
 const { projectId } = useParams(), location = useLocation(), [project, setProject] = useState(null), [error, setError] = useState(null)
 const from = location.state?.galleryFrom
 const back = typeof from === 'string' && /^\/gallery(?:\?|$)/.test(from) ? from : '/gallery'
 const backLabel = '‹ 返回作品展厅'
 useEffect(() => {
  let live = true
  setProject(null)
  setError(null)
  ddc.galleryProject(projectId).then(r => { if (live) setProject(r.project) }, e => { if (live) setError(e) })
  window.scrollTo(0, 0)
  return () => { live = false }
 }, [projectId])
 return <Page wide className="exhibit-project"><Link className="exhibit-back" to={back}>{backLabel}</Link>{error && <Alert tone="warn" title="作品暂不可查看">{errorMessage(error)}</Alert>}{!project && !error && <Loading />}{project && <article>
  <ProjectCover key={project._id} project={project} detail />
  <header className="exhibit-project__header">
   <div className="exhibit-project__top">
    <div className="exhibit-project__identity">
     <span className="exhibit-project__track">{project.track}</span>
     <h1>{project.name}</h1>
     <p className="exhibit-project__team row wrap"><span>{project.teamName}</span>{project.booth?.code && <BoothBadge booth={project.booth} />}</p>
    </div>
   </div>
   <div className="exhibit-project__links">{[['video', '观看演示视频'], ['source', '查看代码'], ['demo', '在线演示']].filter(([k]) => project[k]).map(([k, label]) => <a key={k} className={`btn ${k === 'video' ? 'btn--primary exhibit-video-cta' : k === 'source' && !project.video ? 'btn--primary' : 'btn--ghost'}`} href={project[k]} target="_blank" rel="noopener noreferrer">{k === 'video' && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path fill="currentColor" d="M4 2.5v11L13 8z" /></svg>}{label} ↗</a>)}</div>
  </header>
  <div className="exhibit-project__body"><section className="exhibit-project__about"><h2>作品介绍</h2><p className="exhibit-project__summary">{project.summary || project.punchline}</p><ProjectPlatforms project={project} />{project.technologies?.length > 0 && <div className="exhibit-card__tags">{project.technologies.map(t => <span key={t}>{t}</span>)}</div>}</section><ProjectReadme projectId={project._id} source={project.source} publicView />{project.description && <details className="exhibit-project__legacy"><summary>查看原补充说明</summary><p>{project.description}</p></details>}</div>
 </article>}</Page>
}
