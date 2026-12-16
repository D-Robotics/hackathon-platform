const { fail } = require('../ddc/http')
const GITHUB_SOURCE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/(?:tree|blob)\/\S+)?(?<!\.git)$/

async function verifyGithubRepository(source, request = require('./ssrf-guard').githubRequest) {
  const match = typeof source === 'string' && GITHUB_SOURCE.exec(source)
  if (!match || match.slice(1).some(part => /^\.{1,2}$/.test(part))) fail(400, '请填写有效的 GitHub 仓库地址', 'GITHUB_URL_INVALID')
  const endpoint = `https://api.github.com/repos/${match[1]}/${match[2]}`
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'DDC-Hackathon' }
  if (process.env.DDC_GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.DDC_GITHUB_TOKEN}`
  const get = async url => {
    try { return await request(url, { headers, redirect: 'manual' }) }
    catch (_) { fail(503, 'GitHub 仓库校验暂不可用，请稍后重试', 'GITHUB_UNAVAILABLE') }
  }
  const repo = await get(endpoint)
  if (repo.status === 404) fail(400, 'GitHub 仓库不存在或不是公开仓库', 'GITHUB_REPOSITORY_NOT_PUBLIC')
  if (!repo.ok) fail(503, 'GitHub 仓库校验暂不可用，请稍后重试', 'GITHUB_UNAVAILABLE')
  let detail
  try { detail = await repo.json() } catch (_) { fail(503, 'GitHub 仓库校验暂不可用，请稍后重试', 'GITHUB_UNAVAILABLE') }
  if (detail.private !== false) fail(400, 'GitHub 仓库不存在或不是公开仓库', 'GITHUB_REPOSITORY_NOT_PUBLIC')
  const readme = await get(endpoint + '/readme')
  if (readme.status === 404) fail(400, '仓库默认分支缺少 README，请添加后重试', 'GITHUB_README_MISSING')
  if (!readme.ok) fail(503, 'GitHub 仓库校验暂不可用，请稍后重试', 'GITHUB_UNAVAILABLE')
}
module.exports = { GITHUB_SOURCE, verifyGithubRepository }
