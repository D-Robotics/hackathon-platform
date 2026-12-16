import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui'
import * as ddc from '../src/lib/ddc'
import { ApiError } from '../src/lib/api'
import CheckIn from '../src/pages/admin/CheckIn'

vi.mock('../src/session', () => ({ useSession: () => ({ session: { token: 'test' }, me: { name: '签到员' }, access: { staff: true, permissions: { checkin: true } } }) }))
vi.mock('../src/lib/ddc')
const row = { id: 'reg-1', user: 'p', status: 'confirmed', version: 3, details: { name: '选手甲', org: '测试大学', phone: '138****0000' }, history: [] }
beforeEach(() => {
  vi.resetAllMocks()
  ddc.checkInApplications.mockImplementation(async ({ status }) => ({ applications: !status || status === 'confirmed' ? [row] : [], pagination: { page: 1, limit: 20, total: !status || status === 'confirmed' ? 1 : 0 } }))
  ddc.checkInCounts.mockResolvedValue({ total: 1, status: { confirmed: 1 }, stage: {} })
})
const show = () => render(<MemoryRouter><ToastProvider><CheckIn /></ToastProvider></MemoryRouter>)
const scanBox = () => screen.getByRole('textbox', { name: '扫描选手个人码' })

it('is scan-only and no longer shows participants\' personal codes', async () => {
  show()
  await screen.findByText('选手甲')
  expect(scanBox()).toHaveAttribute('placeholder', '扫码枪扫描')
  expect(screen.queryByText('选手个人码')).toBeNull()
  expect(screen.queryByRole('button', { name: '个人码' })).toBeNull()
})

it('checks a scanned participant in at once, without the ID dialog, and keeps the scan box focused', async () => {
  ddc.scanCheckIn.mockResolvedValue({ ok: true, id: 'reg-1', name: '选手甲', status: 'checkedIn', version: 4, checkedInAt: '2030-12-05T01:00:00Z' })
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:ABCDEFGHJKLM{Enter}')
  expect(ddc.scanCheckIn).toHaveBeenCalledWith('DDC:U:ABCDEFGHJKLM')
  expect(await screen.findByText('选手甲 签到完成')).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(ddc.checkIn).not.toHaveBeenCalled()
  await waitFor(() => expect(scanBox()).toHaveFocus())
  expect(scanBox()).toHaveValue('')
})

it('reports a repeat scan instead of checking in again', async () => {
  ddc.scanCheckIn.mockResolvedValue({ ok: false, id: 'reg-1', name: '选手甲', status: 'checkedIn', version: 4, checkedInAt: '2030-12-05T01:00:00Z' })
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:ABCDEFGHJKLM{Enter}')
  expect(await screen.findByText(/无需重复签到/)).toBeVisible()
})

it('keeps the ID check for check-in from the list, and returns focus to the scan box afterwards', async () => {
  ddc.checkIn.mockResolvedValue({ ok: true, status: 'checkedIn', version: 4 })
  show()
  await screen.findByText('选手甲')
  await userEvent.click(screen.getByRole('button', { name: '签到' }))
  let dialog = screen.getByRole('dialog', { name: '核验身份并签到' })
  expect(within(dialog).getByRole('button', { name: '完成签到' })).toBeDisabled()
  await userEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  await waitFor(() => expect(scanBox()).toHaveFocus())

  await userEvent.click(screen.getByRole('button', { name: '签到' }))
  dialog = screen.getByRole('dialog', { name: '核验身份并签到' })
  await userEvent.click(within(dialog).getByRole('checkbox'))
  await userEvent.click(within(dialog).getByRole('button', { name: '完成签到' }))
  expect(ddc.checkIn).toHaveBeenCalledWith('reg-1', 3)
  await waitFor(() => expect(scanBox()).toHaveFocus())
})

it('opens on 全部, first among the tabs, with both statuses counted', async () => {
  const done = { ...row, id: 'reg-2', status: 'checkedIn', details: { ...row.details, name: '选手乙' } }
  ddc.checkInApplications.mockImplementation(async ({ status }) => {
    const rows = [row, done].filter(r => !status || r.status === status)
    return { applications: rows, pagination: { page: 1, limit: 20, total: rows.length } }
  })
  ddc.checkInCounts.mockResolvedValue({ total: 2, status: { confirmed: 1, checkedIn: 1 }, stage: {} })
  show()
  await screen.findByText('选手甲')
  expect(screen.getAllByRole('tab').map(t => t.textContent.replace(/\d+$/, ''))).toEqual(['全部', '待签到', '已签到'])
  expect(screen.getByRole('tab', { name: /^全部/ })).toHaveAttribute('aria-selected', 'true')
  expect(await screen.findByText('选手乙')).toBeVisible()
  expect(ddc.checkInApplications).toHaveBeenCalledWith(expect.objectContaining({ status: '', page: 1, limit: 20 }))
  await waitFor(() => expect(screen.getByRole('tab', { name: /^全部/ })).toHaveTextContent('全部2'))
})

it('undoes a mistaken check-in with a reason', async () => {
  const done = { ...row, id: 'reg-2', status: 'checkedIn', version: 5, details: { ...row.details, name: '选手乙' } }
  ddc.checkInApplications.mockResolvedValue({ applications: [done], pagination: { page: 1, limit: 20, total: 1 } })
  ddc.undoCheckIn.mockResolvedValue({ ok: true, status: 'confirmed', version: 6 })
  show()
  await userEvent.click(await screen.findByRole('button', { name: '撤销签到' }))
  const dialog = await screen.findByRole('dialog', { name: '撤销 选手乙 的签到？' })
  expect(within(dialog).getByRole('button', { name: '撤销签到' })).toBeDisabled()
  await userEvent.type(within(dialog).getByRole('textbox', { name: '撤销原因' }), '扫错人')
  await userEvent.click(within(dialog).getByRole('button', { name: '撤销签到' }))
  await waitFor(() => expect(ddc.undoCheckIn).toHaveBeenCalledWith('reg-2', 5, '扫错人'))
  await waitFor(() => expect(scanBox()).toHaveFocus())
})


const scanReply = name => ({ ok: true, id: name, name, status: 'checkedIn', version: 4, checkedInAt: '2030-12-05T01:00:00Z' })
const deferred = () => {
  let resolve, reject
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

it('clears each scan immediately and processes a rapid burst in order without erasing the next partial code', async () => {
  const first = deferred(), second = deferred()
  ddc.scanCheckIn.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:FIRST{Enter}')
  expect(scanBox()).toHaveValue('')
  await userEvent.type(scanBox(), 'DDC:U:SECOND{Enter}')
  expect(scanBox()).toHaveValue('')
  expect(ddc.scanCheckIn).toHaveBeenCalledTimes(1)
  await userEvent.type(scanBox(), 'DDC:U:PARTIAL')
  await act(async () => first.resolve(scanReply('第一位')))
  await waitFor(() => expect(ddc.scanCheckIn).toHaveBeenNthCalledWith(2, 'DDC:U:SECOND'))
  expect(scanBox()).toHaveValue('DDC:U:PARTIAL')
  await act(async () => second.resolve(scanReply('第二位')))
  expect(await screen.findByText('第一位 签到完成')).toBeVisible()
  expect(screen.getByText('第二位 签到完成')).toBeVisible()
  expect(scanBox()).toHaveValue('DDC:U:PARTIAL')
  expect(scanBox()).toHaveFocus()
})

it('keeps a rejected scan visible while processing the next queued scan', async () => {
  const first = deferred()
  ddc.scanCheckIn.mockReturnValueOnce(first.promise).mockResolvedValueOnce(scanReply('下一位'))
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:EXPIRED{Enter}DDC:U:NEXT{Enter}')
  await act(async () => first.reject(new ApiError({ status: 404, code: 'NOT_FOUND', message: '个人码已过期' })))
  expect(await screen.findByText('下一位 签到完成')).toBeVisible()
  expect(screen.getByText('个人码已过期')).toBeVisible()
  expect(ddc.scanCheckIn.mock.calls.map(([code]) => code)).toEqual(['DDC:U:EXPIRED', 'DDC:U:NEXT'])
})

it('lets the server identify a repeated person in a queued burst', async () => {
  const first = deferred()
  ddc.scanCheckIn.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ...scanReply('同一位'), ok: false })
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:SAME{Enter}DDC:U:SAME{Enter}')
  await act(async () => first.resolve(scanReply('同一位')))
  expect(await screen.findByText(/无需重复签到/)).toBeVisible()
  expect(ddc.scanCheckIn.mock.calls.map(([code]) => code)).toEqual(['DDC:U:SAME', 'DDC:U:SAME'])
})

it('does not steal focus from another field when an earlier scan finishes', async () => {
  const first = deferred()
  ddc.scanCheckIn.mockReturnValue(first.promise)
  show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:FIRST{Enter}')
  const search = screen.getByPlaceholderText('搜索姓名、学校/单位、城市或手机号')
  await userEvent.click(search)
  await act(async () => first.resolve(scanReply('已处理')))
  expect(await screen.findByText('已处理 签到完成')).toBeVisible()
  expect(search).toHaveFocus()
})

it('does not submit queued scans or reload the departed page after navigation', async () => {
  const first = deferred()
  ddc.scanCheckIn.mockReturnValue(first.promise)
  const page = show()
  await screen.findByText('选手甲')
  await userEvent.type(scanBox(), 'DDC:U:FIRST{Enter}DDC:U:SECOND{Enter}')
  const loads = ddc.checkInApplications.mock.calls.length
  page.unmount()
  await act(async () => first.resolve(scanReply('已离开')))
  expect(ddc.scanCheckIn).toHaveBeenCalledTimes(1)
  expect(ddc.checkInApplications).toHaveBeenCalledTimes(loads)
})

it('shows camera button on iOS browsers without BarcodeDetector, suppresses mobile keyboard autoFocus, and supports continuous camera check-in', async () => {
  const origSecure = window.isSecureContext
  const origMedia = navigator.mediaDevices
  const origMatchMedia = window.matchMedia
  const origDetector = window.BarcodeDetector
  try {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
    delete window.BarcodeDetector
    window.matchMedia = vi.fn(q => ({ matches: q.includes('pointer: coarse'), addEventListener: () => {}, removeEventListener: () => {} }))

    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }], getVideoTracks: () => [{ stop: stopTrack }] })) },
      configurable: true,
    })
    let queuedCode = 'DDC:U:CAM_ONE'
    window.BarcodeDetector = class {
      async detect() {
        return queuedCode ? [{ rawValue: queuedCode }] : []
      }
    }
    // Verify button still renders even before BarcodeDetector exists:
    const tempDetector = window.BarcodeDetector
    delete window.BarcodeDetector
    const view = show()
    await screen.findByText('选手甲')
    expect(scanBox()).not.toHaveFocus()
    const camBtn = screen.getByRole('button', { name: '摄像头' })
    expect(camBtn).toBeVisible()

    // Restore mock detector to simulate two consecutive camera frames without closing modal
    window.BarcodeDetector = tempDetector
    ddc.scanCheckIn
      .mockResolvedValueOnce(scanReply('连续一号'))
      .mockResolvedValueOnce(scanReply('连续二号'))

    await userEvent.click(camBtn)
    const dialog = await screen.findByRole('dialog', { name: '扫码签到（连续识别）' })
    expect(await within(dialog).findByText('连续一号 签到完成')).toBeVisible()
    // Duplicate frame of the same code within cooldown is ignored:
    expect(ddc.scanCheckIn).toHaveBeenCalledTimes(1)

    // Next person steps up: camera stays open and checks them in immediately
    queuedCode = 'DDC:U:CAM_TWO'
    expect(await within(dialog).findByText('连续二号 签到完成')).toBeVisible()
    expect(ddc.scanCheckIn.mock.calls.map(([c]) => c)).toEqual(['DDC:U:CAM_ONE', 'DDC:U:CAM_TWO'])
    expect(within(dialog).getByRole('button', { name: '完成（已扫 2）' })).toBeVisible()

    await userEvent.click(within(dialog).getByRole('button', { name: '完成（已扫 2）' }))
    expect(stopTrack).toHaveBeenCalled()
    view.unmount()
  } finally {
    Object.defineProperty(window, 'isSecureContext', { value: origSecure, configurable: true })
    Object.defineProperty(navigator, 'mediaDevices', { value: origMedia, configurable: true })
    window.matchMedia = origMatchMedia
    if (origDetector === undefined) delete window.BarcodeDetector
    else window.BarcodeDetector = origDetector
  }
})
