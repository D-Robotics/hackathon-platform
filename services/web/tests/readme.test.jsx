import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router'
import ProjectDetail from '../src/pages/public/ProjectDetail'
import { setSession } from '../src/lib/token'
import userEvent from '@testing-library/user-event'
import { expect, it, vi, beforeEach } from 'vitest'
import ProjectReadme, { ReadmeBody, readmeUrl } from '../src/components/ProjectReadme'
import * as flow from '../src/lib/flow'
vi.mock('../src/lib/flow')
const doc={markdown:'# 项目文档\n\n[跳转](#details)\n\n## Details\n\n|名称|用途|\n|---|---|\n|开发工具|控制|\n\n```python\nprint("hello")\n```\n\n![接线图](images/wiring.png)\n\n<img src="./diagram.png" onerror="alert(1)"><script>alert(1)</script>\n\n[危险](javascript:alert(1))',path:'docs/README.md',ref:'main',htmlBaseUrl:'https://github.com/test/repo/blob/main/docs/',rawBaseUrl:'https://raw.githubusercontent.com/test/repo/main/docs/'}
beforeEach(()=>vi.resetAllMocks())
it('renders GFM, code, relative images and heading anchors without executable HTML',()=>{
 const {container}=render(<ReadmeBody document={doc}/>)
 expect(screen.getByRole('table')).toBeVisible();expect(screen.getByText('print("hello")')).toBeVisible()
 expect(screen.getByAltText('接线图')).toHaveAttribute('src','https://raw.githubusercontent.com/test/repo/main/docs/images/wiring.png')
 expect(screen.getByRole('heading',{name:'Details'})).toHaveAttribute('id','user-content-details')
 expect(screen.getByRole('link',{name:'跳转'})).toHaveAttribute('href','#user-content-details')
 expect(container.querySelector('script')).toBeNull();expect(container.querySelector('[onerror]')).toBeNull()
 expect(screen.getByText('危险').getAttribute('href') || '').not.toMatch(/^javascript:/)
 expect(readmeUrl('../guide.md','href',doc)).toBe('https://github.com/test/repo/blob/main/guide.md')
})
it('uses the assigned round and retries without changing parent inputs',async()=>{
 flow.projectReadme.mockRejectedValueOnce(new Error('GitHub 暂时无法读取')).mockResolvedValueOnce(doc)
 render(<><input aria-label="评分意见" defaultValue="保留评分草稿"/><ProjectReadme projectId="p1" source="https://github.com/test/repo" round="prelim"/></>)
 expect(await screen.findByText('README 暂未加载')).toBeVisible()
 await userEvent.click(screen.getByRole('button',{name:'重新加载'}))
 expect(await screen.findByRole('heading',{name:'项目文档'})).toBeVisible()
 expect(flow.projectReadme).toHaveBeenLastCalledWith('p1','prelim');expect(screen.getByLabelText('评分意见')).toHaveValue('保留评分草稿')
})
it('ignores late responses after switching projects',async()=>{
 let complete;flow.projectReadme.mockImplementationOnce(()=>new Promise(r=>{complete=r})).mockResolvedValueOnce({...doc,markdown:'# 第二个作品'})
 const v=render(<ProjectReadme projectId="p1" source="https://github.com/test/one"/>);v.rerender(<ProjectReadme projectId="p2" source="https://github.com/test/two"/>);
 await screen.findByRole('heading',{name:'第二个作品'});complete(doc);await waitFor(()=>expect(screen.queryByRole('heading',{name:'项目文档'})).toBeNull())
})

it('loads the public README on the first request with a revoked community token in storage', async () => {
 setSession({ provider: 'community', token: 'revoked', expiresAt: new Date(Date.now() + 60000).toISOString() })
 const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, { headers }) => {
  if (headers.Authorization) return Response.json({ code: 'TOKEN_REVOKED' }, { status: 401 })
  return Response.json(url.endsWith('/readme') ? doc : { project: { _id: 'p', name: '作品', source: 'https://github.com/test/repo' } })
 })
 try {
  render(<MemoryRouter initialEntries={['/gallery/p']}><Routes><Route path="/gallery/:projectId" element={<ProjectDetail />} /></Routes></MemoryRouter>)
  expect(await screen.findByRole('heading', { name: '项目文档' })).toBeVisible()
  const requests = fetch.mock.calls.filter(([url]) => url.endsWith('/gallery/p/readme'))
  expect(requests).toHaveLength(1)
  expect(requests[0][1].headers).not.toHaveProperty('Authorization')
 } finally {
  setSession(null)
  fetch.mockRestore()
 }
})

it('resolves responsive picture candidates against the raw README directory', () => {
 const markdown = '<picture><source srcset="pipeline.svg 1x, large.svg 2x"><img src="pipeline.svg"></picture>'
 const { container } = render(<ReadmeBody document={{ ...doc, markdown }} />)
 expect(container.querySelector('source')).toHaveAttribute('srcset', doc.rawBaseUrl + 'pipeline.svg 1x, ' + doc.rawBaseUrl + 'large.svg 2x')
})
