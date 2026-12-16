// Keep application prose as text; only explicitly HTTP(S) URLs become external links.
export default function ApplicationText({ children }) {
  if (typeof children !== 'string') return children
  const parts = []
  let cursor = 0
  for (const match of children.matchAll(/https?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef]+/gi)) {
    let url = match[0].replace(/[.,;:!?]+$/, '')
    for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      while (url.endsWith(close) && url.split(close).length > url.split(open).length) url = url.slice(0, -1)
    }
    try { const parsed = new URL(url); if (!parsed.hostname || !['http:', 'https:'].includes(parsed.protocol)) continue } catch { continue }
    parts.push(children.slice(cursor, match.index))
    parts.push(<a key={match.index} className="application-external-link" href={url} target="_blank" rel="noopener noreferrer">{url}</a>)
    cursor = match.index + url.length
  }
  parts.push(children.slice(cursor))
  return <>{parts}</>
}
