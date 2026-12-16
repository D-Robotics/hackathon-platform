import { useState } from 'react'
import { Link } from 'react-router'
import { BoothBadge } from './Booth'
import { EVENT_SLUG, GALLERY_API_ORIGIN, PUBLIC_PATH } from '../lib/config'

export function ProjectCover({ project, src, detail = false }) {
 const [failed, setFailed] = useState(false)
 const coverBase = GALLERY_API_ORIGIN || `${PUBLIC_PATH}/api/ddc/events/${encodeURIComponent(EVENT_SLUG)}`
 const image = src || (project.hasCover ? `${coverBase}/gallery/${encodeURIComponent(project._id)}/cover` : '')
 return <span className={`exhibit-cover${detail ? ' exhibit-cover--detail' : ''}`}>
  {image && !failed ? <img src={image} alt={`${project.name || '作品'}作品封面`} loading={detail ? 'eager' : 'lazy'} onError={() => setFailed(true)} /> : <span className="exhibit-cover__empty"><span>{project.track || 'Hackathon Platform'}</span><b>{project.name || '你的作品'}</b><small>{failed ? '封面暂时无法加载' : '尚未设置封面'}</small></span>}
  {!detail && project.video && <span className="exhibit-cover__video-badge" aria-hidden="true">▶ 演示视频</span>}
 </span>
}

export function ProjectPlatforms({ project }) {
 return project.platforms?.length ? <div className="exhibit-platforms" aria-label="使用的开发平台">{project.platforms.map(p => <span key={p}>{p}</span>)}</div> : null
}

export function ProjectCardBody({ project, coverSrc }) {
 const tags = project.technologies || []
 return <><ProjectCover key={coverSrc || project._id} project={project} src={coverSrc} /><span className="exhibit-card__text">
  <span className="exhibit-card__classification">{project.track || '项目分类'}</span><strong>{project.name || '作品名称'}</strong>
  <span className="exhibit-card__summary">{project.summary || project.punchline || '填写作品简介，让大家了解你们做了什么。'}</span>
  <span className="exhibit-card__tags">{tags.slice(0, 3).map(t => <span key={t}>{t}</span>)}{tags.length > 3 && <span>+{tags.length - 3}</span>}</span>
  <span className="exhibit-card__platforms" title={(project.platforms || []).join(' · ')}>{ (project.platforms || []).join(' · ') }</span>
 </span><span className="exhibit-card__footer"><span className="row wrap"><span>{project.teamName || '参赛团队'}</span>{project.booth?.code && <BoothBadge booth={project.booth} />}</span><span aria-hidden="true">↗</span></span></>
}

export default function ProjectCard({ project, from }) {
 return <article className="exhibit-card"><Link className="exhibit-card__link" to={`/gallery/${encodeURIComponent(project._id)}`} state={{ galleryFrom: from || '/gallery' }} aria-label={`查看 ${project.name}`}><ProjectCardBody project={project} /></Link></article>
}
