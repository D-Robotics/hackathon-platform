import {beforeEach,expect,it,vi} from "vitest"
import {initRegistrationWindow,renderRegistrationWindow} from "../src/lib/registration-window.js"
beforeEach(()=>{document.body.innerHTML="<a data-opening-link href=\"#signup\">报名尚未开放</a><h2 id=\"signupTitle\"></h2><p id=\"signupSchedule\"></p><p id=\"countdown\"></p><time data-registration-start></time><span data-registration-range></span>"})
it("uses dev-scoped application links and admin-configured dates",()=>{renderRegistrationWindow(document,{start:"2030-11-01T16:00:00Z",end:"2030-11-30T15:59:59Z",serverTime:"2030-11-03T00:00:00Z",open:true},"/dev");expect(document.querySelector("[data-opening-link]")).toHaveAttribute("href","/dev/apply");expect(document.getElementById("signupTitle")).toHaveTextContent("报名进行中");expect(document.querySelector("[data-registration-start]")).toHaveTextContent("11.02")})
it("keeps the participant on the homepage before opening",()=>{renderRegistrationWindow(document,{start:"2030-11-01T16:00:00Z",end:"2030-11-30T15:59:59Z",serverTime:"2030-10-29T12:00:00Z",open:false},"/dev");expect(document.querySelector("[data-opening-link]")).toHaveAttribute("href","#signup");expect(document.getElementById("signupTitle")).toHaveTextContent("报名尚未开放")})


const endedWindow = {
  start: '2030-11-01T16:00:00Z',
  end: '2030-11-30T15:59:59Z',
  serverTime: '2030-12-01T00:00:00Z',
  open: false,
}

it('hides registration after closing for guests and unregistered users', () => {
  renderRegistrationWindow(document, endedWindow, '', '/apply', '开始报名', false)
  expect(document.querySelector('[data-opening-link]').hidden).toBe(true)
})

it.each([
  ['/admin/applications', '进入工作台'],
  ['/judging', '进入评审'],
])('shows the role entry at %s after registration closes', (href, label) => {
  document.body.insertAdjacentHTML('beforeend', '<a data-opening-link><span data-opening-label></span><i></i></a>')
  renderRegistrationWindow(document, endedWindow, '', href, label, true)
  for (const link of document.querySelectorAll('[data-opening-link]')) {
    expect(link.hidden).toBe(false)
    expect(link).toHaveAttribute('href', href)
    expect(link.textContent).toBe(label)
  }
  expect(document.querySelector('[data-opening-label]')).toHaveTextContent(label)
})

it('updates the closed CTA immediately when navigation resolves or logs out', async () => {
  const fetchWindow = vi.fn(async () => new Response(JSON.stringify(endedWindow)))
  vi.stubGlobal('fetch', fetchWindow)
  let judge = false
  const dispose = initRegistrationWindow({
    eventSlug: 'hackathon-demo',
    applicationHref: () => judge ? '/judging' : '/apply',
    applicationLabel: () => judge ? '进入评审' : '',
    keepWhenClosed: () => judge,
  })
  try {
    const link = document.querySelector('[data-opening-link]')
    await vi.waitFor(() => expect(link.hidden).toBe(true))
    judge = true
    window.dispatchEvent(new Event('ddc:navigation-updated'))
    expect(link.hidden).toBe(false)
    expect(link).toHaveAttribute('href', '/judging')
    expect(link.textContent).toBe('进入评审')
    judge = false
    window.dispatchEvent(new Event('ddc:navigation-updated'))
    expect(link.hidden).toBe(true)
    expect(fetchWindow).toHaveBeenCalledTimes(1)
  } finally {
    dispose()
    vi.unstubAllGlobals()
  }
})
