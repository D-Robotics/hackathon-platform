import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { formFrom } from '../src/lib/application'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import Apply from '../src/pages/Apply'
vi.mock('../src/lib/ddc')
vi.mock('../src/session', () => ({ useSession: () => ({ refresh: async () => {}, refreshUnread: async () => {} }) }))
// Google Translate replaces React's text nodes with nested font elements.
function translate(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const node of nodes) {
    if (!node.textContent.trim() || node.parentElement.closest('input,textarea,script,style,[translate="no"],font')) continue
    const outer = document.createElement('font'), inner = document.createElement('font')
    inner.textContent = node.textContent; outer.append(inner); node.replaceWith(outer)
  }
}
beforeEach(() => {
  vi.resetAllMocks()
  ddc.guardian.mockResolvedValue(null)
  ddc.application.mockResolvedValue({registrationId:'translation-test',version:1,application:{ageGroup:'18—30 岁',name:'测试',status:'draft',skills:[]}})
  ddc.saveDraft.mockResolvedValue({version:2})
})
it('keeps translated application mounted through edits, autosave and conditional fields', async () => {
  render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)
  await screen.findByText('先认识一下你')
  translate(document.body)
  fireEvent.change(document.querySelector('[name="name"]'), {target:{value:'海外测试'}})
  await waitFor(() => expect(document.querySelector('.saved').textContent).toContain('已自动保存'), {timeout:3000})
  translate(document.body)
  fireEvent.change(document.querySelector('[name="name"]'), {target:{value:'海外测试二'}})
  await waitFor(() => expect(document.querySelector('.saved').textContent).toContain('已自动保存'), {timeout:3000})
  translate(document.body)
  fireEvent.click(screen.getByRole('radio',{name:'18 岁以下'}))
  expect(document.querySelector('[name="guardianPhone"]')).not.toBeNull()
  translate(document.body)
  fireEvent.click(screen.getByRole('radio',{name:'18—30 岁'}))
  expect(document.querySelector('[name="guardianPhone"]')).toBeNull()
  expect(document.querySelector('[name="name"]').value).toBe('海外测试二')
})
it('supports translated validation, team fields, counters, terms and step navigation', async () => {
  render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)
  await screen.findByText('先认识一下你')
  translate(document.body)
  fireEvent.click(screen.getByRole('button',{name:/确认提交/}))
  fireEvent.click(screen.getByRole('checkbox',{name:/我已阅读并同意/}))
  fireEvent.click(screen.getByRole('button',{name:/提交申请/}))
  expect(await screen.findByText('请填写联系电话')).toBeVisible()
  translate(document.body)
  fireEvent.change(document.querySelector('[name="phone"]'),{target:{value:'13800000000'}})
  fireEvent.change(document.querySelector('[name="email"]'),{target:{value:'qa@example.com'}})
  fireEvent.click(screen.getByRole('button',{name:/保存并继续/}))
  await screen.findByText('你擅长什么，做过什么？')
  translate(document.body)
  fireEvent.click(screen.getByRole('radio',{name:'已有意向伙伴'}))
  expect(document.querySelector('[name="teamInfo"]')).not.toBeNull()
  translate(document.body)
  fireEvent.click(screen.getByRole('radio',{name:'寻找队友'}))
  expect(document.querySelector('[name="teamInfo"]')).toBeNull()
  fireEvent.change(document.querySelector('[name="experience"]'),{target:{value:'机器人项目'}})
  translate(document.body)
  fireEvent.change(document.querySelector('[name="experience"]'),{target:{value:'机器人项目更新'}})
  expect(document.querySelector('[name="experience"]').closest('label').querySelector('.field__count').textContent).toMatch(/^7 \/ /)
  fireEvent.click(screen.getByRole('button',{name:/确认提交/}))
  translate(document.body)
  fireEvent.click(screen.getByRole('button',{name:/提交申请/}))
  await waitFor(() => expect(document.activeElement).toHaveAttribute('data-field','skills'))
  expect(ddc.submit).not.toHaveBeenCalled()
})

const complete = {
  ...formFrom({}), name: '选手甲', phone: '+86 139-0000-0000', email: 'xu@example.com', position: '嵌入式工程', skills: ['嵌入式'], experience: 'e', priorWork: 'p', idea: 'i', onsiteWork: 'o', link: '主页 https://example.com/xu', team: '寻找队友',
  schemaVersion:2,ageGroup:'18—30 岁',city:'示例城市',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',projectBasis:'暂无项目（从零开发或现场组队）',travel:'交通与住宿均自行安排',privacyConsent:true,rdkPlan: 'r', aiNativePlan: 'a', hardwareNeeds: 'h', attendance: '计划全程参加',
}

it('can retry submission after translating both the ready and submitting buttons', async () => {
  ddc.application.mockResolvedValue({registrationId:'translation-submit',version:1,application:{...complete,status:'draft'}})
  let rejectSubmit
  ddc.submit.mockImplementation(() => new Promise((_, reject) => { rejectSubmit = reject }))
  render(<MemoryRouter><ToastProvider><Apply /></ToastProvider></MemoryRouter>)
  await screen.findByText('先认识一下你')
  fireEvent.click(screen.getByRole('button',{name:/确认提交/}))
  translate(document.body)
  fireEvent.click(screen.getByRole('button',{name:/提交申请/}))
  await waitFor(() => expect(ddc.submit).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('button',{name:/提交中/})).toBeDisabled()
  translate(document.body)
  rejectSubmit(new Error('测试网络失败'))
  await waitFor(() => expect(screen.getByRole('button',{name:/提交申请/})).toBeEnabled())
  translate(document.body)
  fireEvent.click(screen.getByRole('button',{name:/提交申请/}))
  await waitFor(() => expect(ddc.submit).toHaveBeenCalledTimes(2))
  rejectSubmit(new Error('测试网络失败'))
  await waitFor(() => expect(screen.getByRole('button',{name:/提交申请/})).toBeEnabled())
})
