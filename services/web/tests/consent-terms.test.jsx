import { MemoryRouter } from 'react-router'
import Project from '../src/pages/Project'
import ProjectGuide from '../src/pages/public/ProjectGuide'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
import {render,screen,within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {expect,it,vi} from 'vitest'
import ConsentField from '../src/components/ConsentField'
import schema from '../src/registration-form.json'
import terms from '../src/registration-terms.json'
const fields=schema.fields.filter(f=>f.type==='consent')
const markdown=terms.terms.privacyConsent.markdown
// 首行是加粗标题，末行是联系方式；渲染后各自成为可见文本。
const firstLine=markdown.slice(0,markdown.indexOf('\n')).replace(/\*\*/g,'')
const lastLine=markdown.trimEnd().slice(markdown.trimEnd().lastIndexOf('\n')+1).replace(/\*\*/g,'')
it.each(fields)('opens the full $key policy without checking its consent box',async field=>{const change=vi.fn();render(<ConsentField field={field} checked={false} onChange={change}/>)
 expect(screen.getByRole('checkbox')).not.toBeChecked()
 await userEvent.click(screen.getByRole('button',{name:`《${terms.terms[field.key].shortTitle}》`}))
 const dialog=screen.getByRole('dialog')
 // 完整正文首尾都在弹窗里，可从头读到尾。
 expect(dialog).toHaveTextContent(firstLine)
 expect(dialog).toHaveTextContent(lastLine)
 // 面向选手的正文不出现技术版本号或源文档地址。
 expect(within(dialog).queryByText(terms.version)).toBeNull()
 expect(dialog).not.toHaveTextContent('internal.invalid')
 await userEvent.click(within(dialog).getByRole('button',{name:'关闭',exact:true}))
 expect(screen.queryByRole('dialog')).toBeNull()
 expect(change).not.toHaveBeenCalled()
 expect(screen.getByRole('checkbox')).not.toBeChecked()})
it('renders the policy headings and numbered sections from the markdown',async()=>{render(<ConsentField field={fields[0]} checked={false} onChange={()=>{}}/>)
 await userEvent.click(screen.getByRole('button',{name:'《个人信息保护协议》'}))
 const dialog=screen.getByRole('dialog')
 // 9 节标题正常渲染，编号列表成列表，而不是被压成一段纯文本。
 for(const section of ['我们收集的个人信息','资料用途与管理','请通过页面所列渠道联系组委会'])
  expect(dialog).toHaveTextContent(section)
 expect(within(dialog).getAllByRole('list').length).toBeGreaterThanOrEqual(2)
 expect(within(dialog).getByText('我们收集的个人信息').tagName).toBe('STRONG')})
it('changes consent only through its independent checkbox',async()=>{const change=vi.fn();render(<ConsentField field={fields[0]} checked={false} onChange={change}/>)
 await userEvent.click(screen.getByRole('checkbox'))
 expect(change).toHaveBeenCalledWith(true)
 expect(change).toHaveBeenCalledTimes(1)})
it('shows the configured organiser and contact in production terms',async()=>{expect(terms.controllerName).toBe('Hackathon Organising Committee');expect(terms.contact).toBe('contact@example.com')
 render(<ConsentField field={fields[0]} checked={false} onChange={()=>{}}/>)
 await userEvent.click(screen.getByRole('button',{name:'《个人信息保护协议》'}))
 expect(screen.getByRole('dialog')).toHaveTextContent('contact@example.com')
 expect(screen.getByRole('dialog')).toHaveTextContent('组织方名称')})

vi.mock('../src/lib/flow')
vi.mock('../src/lib/ddc')

async function readTeamTerms() {
 const link = await screen.findByRole('button', { name: '《团队作品展示与宣传授权协议》' })
 await userEvent.click(link)
 const dialog = screen.getByRole('dialog')
 for (const text of ['自团队确认提交起', 'Hackathon Organising Committee', 'contact@example.com']) {
   expect(dialog).toHaveTextContent(text)
 }
 const headings = within(dialog).getAllByRole('heading', { level: 1 })
 expect(headings.map(node => node.textContent)).toEqual(['一、授权材料', '二、使用目的', '三、传播渠道', '四、使用方式', '五、第三方处理与提供', '六、权利归属与许可性质', '七、不侵权保证', '八、授权生效及授权期间', '九、处理请求'])
 await userEvent.click(within(dialog).getByRole('button', { name: '关闭', exact: true }))
 expect(screen.queryByRole('dialog')).toBeNull()
}

function showProject(isOwner, consent) {
 flow.state.mockResolvedValue({
   eligible: true, myTeam: { _id: 'team', isMember: isOwner, isOwner, members: [] },
   project: { name: '测试作品', ddcCaseConsent: consent },
   files: [], window: { start: '2030-01-01', end: '2031-01-01', serverTime: '2030-12-05' }
 })
 render(<MemoryRouter><ToastProvider><Project /></ToastProvider></MemoryRouter>)
}

it('opens the agreement in the editor without changing either checkbox state', async () => {
 showProject(true, false)
 const checkbox = await screen.findByRole('checkbox', { name: /代表参赛团队同意/ })
 await readTeamTerms()
 expect(checkbox).not.toBeChecked()
 await userEvent.click(checkbox)
 expect(checkbox).toBeChecked()
 await readTeamTerms()
 expect(checkbox).toBeChecked()
})

it('opens the full agreement from the guide', async () => {
 render(<MemoryRouter><ProjectGuide /></MemoryRouter>)
 await readTeamTerms()
})

it.each([[true, '已同意'], [false, '未确认']])('shows recorded consent %s in the read-only project', async (consent, status) => {
 showProject(false, consent)
 expect(await screen.findByText(status)).toBeVisible()
 await readTeamTerms()
})
