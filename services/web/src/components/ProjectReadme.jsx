import { useEffect, useState } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import * as flow from '../lib/flow'
import * as ddc from '../lib/ddc'
import { Alert, Loading } from './ui'
import '../styles/readme.css'

export function readmeUrl(value, key, doc) {
  if (value.startsWith('#')) return '#user-content-' + value.slice(1).replace(/^user-content-/, '')
  const safe = defaultUrlTransform(value)
  if (!safe) return ''
  try {
    const url = new URL(safe, key === 'src' ? doc.rawBaseUrl : doc.htmlBaseUrl)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch { return '' }
}
function imageCandidates(srcSet, doc) {
  return srcSet?.split(/,(?=\s|[^,\s]+(?:\s|$))/).flatMap(candidate => {
    const [path, descriptor] = candidate.trim().split(/\s+/)
    const url = path && readmeUrl(path, 'src', doc)
    return url ? [[url, descriptor].filter(Boolean).join(' ')] : []
  }).join(', ') || undefined
}

export function ReadmeBody({ document }) {
  return <div className="readme-body"><Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw, rehypeSlug, rehypeSanitize]}
    urlTransform={(url, key) => readmeUrl(url, key, document)}
    components={{ a: ({ node, ...props }) => <a {...props} target={props.href?.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer" />, source: ({ node, srcSet, ...props }) => <source {...props} srcSet={imageCandidates(srcSet, document)} />, img: ({ node, srcSet, ...props }) => <img {...props} srcSet={imageCandidates(srcSet, document)} loading="lazy" referrerPolicy="no-referrer" /> }}
  >{document.markdown}</Markdown></div>
}
export default function ProjectReadme({ projectId, source, round, publicView = false }) {
  const [state, setState] = useState({}), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!projectId || !source) { setState({}); return }
    let live = true
    setState({ loading: true })
    const load = publicView ? ddc.projectReadme(projectId) : flow.projectReadme(projectId, round)
    Promise.resolve(load).then(document => { if (live) setState({ document }) }, error => { if (live) setState({ error }) })
    return () => { live = false }
  }, [projectId, source, round, publicView, attempt])
  if (!source || !projectId) return null
  return <section className={publicView ? "readme-panel readme-panel--public" : "card readme-panel"} aria-label="README 文档">
    <div className="readme-head"><div><h2 className="card__title">README · 项目文档</h2></div>
      <button type="button" className="btn btn--ghost btn--sm" disabled={state.loading} onClick={() => setAttempt(n => n + 1)}>重新加载</button>
    </div>
    {state.loading && <Loading />}
    {state.error && <Alert tone="warn" title="README 暂未加载">{state.error.message || '请稍后重试。'}</Alert>}
    {state.document && <><p className="readme-source muted small"><span>{state.document.path}</span><span>分支 {state.document.ref}</span></p><ReadmeBody document={state.document} /></>}
  </section>
}
