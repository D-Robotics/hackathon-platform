import { describe, expect, it } from 'vitest'
import { pageTitle } from '../src/lib/page-title'

describe('pageTitle', () => {
  it('keeps the brand alone on the homepage', () => {
    expect(pageTitle('/')).toBe('Hackathon Platform')
  })

  it('appends the page name after a middle dot', () => {
    expect(pageTitle('/project/guide')).toBe('Hackathon Platform · 作品提交指南')
    expect(pageTitle('/gallery/abc')).toBe('Hackathon Platform · 作品详情')
    expect(pageTitle('/judging/abc')).toBe('Hackathon Platform · 作品评分')
    expect(pageTitle('/me')).toBe('Hackathon Platform · 我的报名')
    expect(pageTitle('/gallery')).toBe('Hackathon Platform · 项目展示')
    expect(pageTitle('/admin/overview')).toBe('Hackathon Platform · 总览')
    expect(pageTitle('/admin/applications/guardians')).toBe('Hackathon Platform · 监护人确认')
  })

  it('ignores trailing slashes', () => {
    expect(pageTitle('/me/')).toBe('Hackathon Platform · 我的报名')
  })

  it('names detail pages by kind', () => {
    expect(pageTitle('/admin/applications/abc')).toBe('Hackathon Platform · 报名详情')
    expect(pageTitle('/admin/teams/abc')).toBe('Hackathon Platform · 团队详情')
  })

  it('falls back to the 404 name for unknown paths', () => {
    expect(pageTitle('/missing')).toBe('页面不存在')
  })
})
