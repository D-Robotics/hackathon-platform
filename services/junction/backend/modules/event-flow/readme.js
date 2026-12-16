const { fail } = require('../ddc/http')
const cache = new Map()
const TTL = 5 * 60 * 1000
const MAX_BYTES = 512 * 1024
const encPath = s => s.split('/').map(encodeURIComponent).join('/')

async function fetchReadme(source, request = require('./ssrf-guard').githubRequest) {
  let u, segments
  try {
    u = new URL(source)
    segments = u.pathname.replace(/\/$/, '').split('/').slice(1).map(decodeURIComponent)
    if (segments.some(part => part === '.' || part === '..' || /[\\/\0]/.test(part))) throw new Error('Invalid path')
  } catch { fail(400, '请先保存有效的 GitHub 仓库地址', 'GITHUB_URL_INVALID') }
  if (typeof source !== 'string' || u.port || u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password) fail(400, '仅支持公开 GitHub 仓库', 'GITHUB_URL_INVALID')
  const [owner, repo, kind, ...tail] = segments
  if (!/^[\w.-]+$/.test(owner || '') || !/^[\w.-]+$/.test(repo || '') || repo.endsWith('.git') || (kind && !['tree', 'blob'].includes(kind))) fail(400, 'GitHub 地址格式不正确', 'GITHUB_URL_INVALID')
  const base = `https://api.github.com/repos/${owner}/${repo}`
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'DDC-Hackathon' }
  if (process.env.DDC_GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.DDC_GITHUB_TOKEN}`
  async function get(url, missing) {
    let r
    try { r = await request(url, { headers, redirect: 'manual' }) }
    catch { fail(503, 'GitHub 暂时无法连接，请稍后重试', 'GITHUB_UNAVAILABLE') }
    if (r.status === 404) fail(404, missing, 'README_NOT_FOUND')
    if (!r.ok) fail(503, 'GitHub 暂时无法读取，请稍后重试', 'GITHUB_UNAVAILABLE')
    try { return await r.json() } catch { fail(503, 'GitHub 返回内容无效，请重试', 'GITHUB_UNAVAILABLE') }
  }
  const repository = await get(base, '仓库不存在或未公开')
  if (repository.private !== false) fail(404, '仓库不存在或未公开', 'README_NOT_FOUND')
  const ref = kind ? tail.shift() : repository.default_branch
  if (!ref || (kind === 'blob' && !tail.length)) fail(400, '请填写完整的仓库或 Markdown 文件地址', 'GITHUB_URL_INVALID')
  const target = tail.join('/')
  if (kind === 'blob' && !/\.(md|markdown|mdown)$/i.test(target)) fail(400, '文件地址应指向 Markdown 文档', 'GITHUB_URL_INVALID')
  const endpoint = kind === 'blob' ? `/contents/${encPath(target)}` : `/readme${target ? '/' + encPath(target) : ''}`
  const file = await get(`${base}${endpoint}?ref=${encodeURIComponent(ref)}`, '指定位置没有 README 或 Markdown 文件')
  if (file.encoding !== 'base64' || typeof file.content !== 'string' || file.size > MAX_BYTES) fail(422, '文档超过在线预览大小或不是可读取的文本', 'README_TOO_LARGE')
  const bytes = Buffer.from(file.content, 'base64')
  if (bytes.length > MAX_BYTES) fail(422, '文档超过在线预览大小', 'README_TOO_LARGE')
  const path = file.path || target || 'README.md'
  const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  return { markdown: bytes.toString('utf8'), path, ref, source, sha: file.sha, fetchedAt: new Date().toISOString(), htmlUrl: `https://github.com/${owner}/${repo}/blob/${encPath(ref)}/${encPath(path)}`, htmlBaseUrl: `https://github.com/${owner}/${repo}/blob/${encPath(ref)}/${encPath(parent)}`, rawBaseUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${encPath(ref)}/${encPath(parent)}` }
}
async function readReadme(source) {
  const entry = cache.get(source)
  if (entry && entry.expires > Date.now()) return entry.promise
  // Shared by views of the same repository, including concurrent judge requests.
  if (cache.size >= 100) cache.delete(cache.keys().next().value)
  const promise = fetchReadme(source).catch(e => { if (cache.get(source)?.promise === promise) cache.delete(source); throw e })
  cache.set(source, { expires: Date.now() + TTL, promise })
  return promise
}
module.exports = { fetchReadme, readReadme }
