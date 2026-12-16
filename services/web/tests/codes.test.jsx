import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PersonalCodeButton, PersonalCodeCard, PersonalCodeDisplay, QrCode } from '../src/components/codes'
import * as ddc from '../src/lib/ddc'

vi.mock('../src/session', () => ({ useSession: () => ({ me: { name: '测试选手' }, access: { approved: true, status: 'confirmed' } }) }))

const first = 'DDC:U:ABCDEFGHJKLM', second = 'DDC:U:NPQRSTUVWXYZ'
const response = (body, status = 200) => new Response(JSON.stringify(body?.badge || body), { status, headers: { 'Content-Type': 'application/json' } })
const badge = (code = first, lifetime = 120000, offset = 0) => ({ code, serverTime: new Date(Date.now() + offset).toISOString(), expiresAt: new Date(Date.now() + offset + lifetime).toISOString() })
const advance = async ms => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const show = async element => { await act(async () => { render(element) }) }
const expectQrOnly = () => {
  expect(screen.getByRole('img')).toBeVisible()
  expect(document.querySelector('.personal-code')).toBeNull()
  expect(document.body).not.toHaveTextContent(/ABCD EFGH JKLM|NPQR STUV WXYZ|DDC:U:/)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2030-10-19T10:00:00Z'))
  vi.stubGlobal('fetch', vi.fn(async () => response({ badge: badge() })))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('refreshes the inline QR at two minutes without displaying the credential as text', async () => {
  fetch.mockResolvedValueOnce(response({ badge: badge(first) }))
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await show(<PersonalCodeCard title="我的个人码">现场出示</PersonalCodeCard>)
  const svg = screen.getByRole('img').innerHTML
  expectQrOnly()
  expect(screen.getByText(/120 秒后刷新/)).toBeVisible()
  await advance(119000)
  expect(screen.getByText(/1 秒后刷新/)).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(1000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expectQrOnly()
  expect(screen.getByRole('img').innerHTML).not.toBe(svg)
})

it('uses server time and remaining lifetime when the client clock is wrong', async () => {
  fetch.mockResolvedValueOnce(response({ badge: badge(first, 7000, 3600000) }))
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await show(<PersonalCodeDisplay />)
  const svg = screen.getByRole('img').innerHTML
  expect(screen.getByText(/7 秒后刷新/)).toBeVisible()
  await advance(7000)
  expectQrOnly()
  expect(screen.getByRole('img').innerHTML).not.toBe(svg)
})

it.each([23, 58])('opening at second %i refreshes at the next two-minute boundary', async secondOfMinute => {
  vi.setSystemTime(new Date(`2030-10-19T10:00:${secondOfMinute}Z`))
  const lifetime = 120000 - Date.now() % 120000
  fetch.mockResolvedValueOnce(response({ badge: badge(first, lifetime) }))
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await show(<PersonalCodeDisplay />)
  const svg = screen.getByRole('img').innerHTML
  expect(screen.getByText(`${lifetime / 1000} 秒后刷新`)).toBeVisible()
  await advance(lifetime - 250)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(250)
  expect(Date.now() % 120000).toBe(0)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('img').innerHTML).not.toBe(svg)
  expect(screen.getByText('120 秒后刷新')).toBeVisible()
  expectQrOnly()
})

it('hides an expired code on refresh failure and automatically recovers', async () => {
  fetch.mockResolvedValueOnce(response({ badge: badge() }))
  fetch.mockResolvedValueOnce(response({ error: '服务暂不可用' }, 500))
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await show(<PersonalCodeDisplay />)
  await advance(120000)
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.queryByText('ABCD EFGH JKLM')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('正在自动重试')
  await advance(5000)
  expectQrOnly()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('does not display a response that expired while the network request was pending', async () => {
  let resolve
  const old = response({ badge: badge(first, 1000) })
  fetch.mockImplementationOnce(() => new Promise(r => { resolve = r }))
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await show(<PersonalCodeDisplay />)
  await advance(2000)
  await act(async () => resolve(old))
  expect(screen.queryByRole('img')).toBeNull()
  await advance(250)
  expectQrOnly()
})

it('stops refreshing when closed and fetches again when the modal reopens', async () => {
  await show(<PersonalCodeButton />)
  expect(fetch).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '我的个人码' })))
  expectQrOnly()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '关闭' })))
  await advance(125000)
  expect(fetch).toHaveBeenCalledTimes(1)
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '我的个人码' })))
  expect(fetch).toHaveBeenCalledTimes(2)
  expectQrOnly()
})

it('refreshes after returning to the page without showing a cached QR', async () => {
  await show(<PersonalCodeDisplay />)
  let hidden = true
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  await act(async () => fireEvent(document, new Event('visibilitychange')))
  await advance(125000)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('img')).toBeNull()
  fetch.mockImplementation(async () => response({ badge: badge(second) }))
  hidden = false
  await act(async () => fireEvent(document, new Event('visibilitychange')))
  expectQrOnly()
})

it('refreshes codes loaded through the admin personal-code endpoint too', async () => {
  fetch.mockResolvedValueOnce(response(badge(first)))
  fetch.mockImplementation(async () => response(badge(second)))
  const loadCode = () => ddc.personalCode('registration-1')
  await show(<PersonalCodeDisplay loadCode={loadCode} label="选手的个人码二维码" />)
  await advance(120000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/applications/registration-1/personal-code'))).toBe(true)
  expectQrOnly()
})

it('keeps equipment QR codes static without refresh requests', async () => {
  await show(<QrCode text="DDC:A:static-device-token" label="设备二维码" />)
  const svg = screen.getByRole('img').innerHTML
  await advance(90000)
  expect(screen.getByRole('img').innerHTML).toBe(svg)
  expect(fetch).not.toHaveBeenCalled()
})
