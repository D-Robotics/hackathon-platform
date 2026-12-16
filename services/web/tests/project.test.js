import { describe, expect, it } from 'vitest'
import { personName } from '../src/lib/format'
import { MAX_FILES, fileProblem, formFrom, sharedVideo, saveErrors, submitErrors, windowState } from '../src/lib/project'

// Files as the page sees them: the cover must be an already-uploaded image attachment.
const files = [{ _id: 'f1', name: 'evidence.txt' }, { _id: 'f2', name: 'cover.png' }]
const complete = { ...formFrom(null), name: '灵巧手', track: '具身智能', punchline: 'p', summary: 's', platforms: ['Robotics'], description: 'd', technologies: ['Robotics'], video:'https://media.example.org/a/demo', source: 'https://github.com/ddc-labs/hand', sourcePublic: true, coverFileId: 'f2', caseConsent: true, priorWork: 'a', onsiteWork: 'b', rdkPlan: 'c', aiNativePlan: 'e' }

describe('project rules', () => {
  it('maps a project record to the project.save shape', () => {
    const f = formFrom({ name: 'x', track: '端侧 AI', platforms: ['Robotics', 'nope'], technologies: ['ROS 2'], sourcePublic: true, ddcEvidence: { onsiteWork: 'live' }, ddcCaseConsent: true, ddcRevision: 3 })
    expect(f).toMatchObject({ name: 'x', track: '端侧 AI', platforms: ['Robotics'], technologies: ['ROS 2'], sourcePublic: true, onsiteWork: 'live', priorWork: '', caseConsent: true })
    expect(f).not.toHaveProperty('ddcRevision')
    expect(formFrom({ track: 'unknown' }).track).toBe('')
  })

  it('needs a name and track to save, and valid links', () => {
    expect(Object.keys(saveErrors(formFrom(null))).sort()).toEqual(['name', 'track'])
    expect(saveErrors({ ...complete, demo: 'javascript:alert(1)' })).toHaveProperty('demo')
    expect(saveErrors({ ...complete, source: 'https://u:p@github.com/x' })).toHaveProperty('source')
    expect(saveErrors(complete)).toEqual({})
  })

  it('needs introduction, evidence, GitHub source, cover, consent and files to submit', () => {
    expect(submitErrors(complete, files)).toEqual({})
    expect(Object.keys(submitErrors({ ...complete, rdkPlan: ' ', technologies: [] }, [])).sort()).toEqual(['cover', 'files', 'rdkPlan', 'technologies'])
    expect(Object.keys(submitErrors({ ...complete, summary: ' ', platforms: [], sourcePublic: false, coverFileId: 'f1', caseConsent: false }, files)).sort()).toEqual(['consent', 'cover', 'platforms', 'summary'])
  })

  it('accepts only a public GitHub repository as the case source', () => {
    for (const ok of ['https://github.com/ddc/robot', 'https://github.com/ddc/robot/tree/main/docs', 'https://github.com/ddc/robot/blob/main/docs/a.md']) expect(submitErrors({ ...complete, source: ok }, files).source).toBeUndefined()
    for (const bad of ['https://gitee.com/ddc/robot', 'https://github.com/ddc/robot.git', 'https://raw.githubusercontent.com/ddc/robot/main/README.md']) expect(submitErrors({ ...complete, source: bad }, files)).toHaveProperty('source')
  })

  it('checks attachments before upload like the API does', () => {
    const f = (name, size = 10) => ({ name, size })
    expect(fileProblem(f('slides.pdf'), 0)).toBeNull()
    expect(fileProblem(f('photo.JPEG'), 0)).toBeNull()
    expect(fileProblem(f('tool.exe'), 0)).toMatch(/仅支持/)
    expect(fileProblem(f('note.txt'), 0)).toMatch(/仅支持/)
    expect(fileProblem(f('a.pdf', 0), 0)).toMatch(/空/)
    expect(fileProblem(f('a.pdf', 11 * 1024 * 1024), 0)).toMatch(/10 MiB/)
    expect(fileProblem(f('a.pdf'), MAX_FILES)).toMatch(/最多/)
  })

  it('reads the submission window by server time', () => {
    const w = { start: '2030-11-28T00:00:00Z', end: '2030-11-30T10:00:00Z' }
    expect(windowState({ ...w, serverTime: '2030-11-29T00:00:00Z' }).open).toBe(true)
    expect(windowState({ ...w, serverTime: '2030-11-01T00:00:00Z' })).toMatchObject({ open: false, before: true })
    expect(windowState({ ...w, serverTime: '2030-11-30T10:00:00Z' }).open).toBe(false)
    expect(windowState({ ...w, serverTime: '2030-11-29T00:00:00Z', closedForJudging: true }).open).toBe(false)
    expect(windowState({ serverTime: '2030-11-29T00:00:00Z' }).text).toBe('作品提交期尚未公布')
  })

  it('drops the space the team API puts inside Chinese names only', () => {
    expect(personName('选手 乙')).toBe('选手乙')
    expect(personName('Ada Lovelace')).toBe('Ada Lovelace')
    expect(personName(undefined)).toBe('')
  })
})


it('accepts one introduction, optional detail, and a cover without ZIP', () => {
  expect(submitErrors({ ...complete, punchline: '', description: '', summary: '简'.repeat(200) }, [files[1]])).toEqual({})
  expect(submitErrors({ ...complete, summary: '简'.repeat(201) }, files)).toHaveProperty('summary')
})
it('preserves existing text and lets an unchanged long introduction remain a draft', () => {
  const old = { summary: '旧'.repeat(300), punchline: '原一句话', description: '原说明' }
  expect(formFrom(old)).toMatchObject(old)
  expect(saveErrors({ ...complete, ...old }, old)).toEqual({})
  expect(submitErrors({ ...complete, ...old }, files)).toHaveProperty('summary')
  expect(saveErrors({ ...complete, ...old, summary: '新'.repeat(201) }, old)).toHaveProperty('summary')
  expect(formFrom({ punchline: '旧短介绍' }).summary).toBe('旧短介绍')
})
it('matches community ZIP and cover limits', () => {
  expect(fileProblem({ name: 'source.zip', size: 50 * 1024 * 1024 }, 0)).toBeNull()
  expect(fileProblem({ name: 'source.zip', size: 50 * 1024 * 1024 + 1 }, 0)).toMatch(/50 MiB/)
  for (const ext of ['png','jpg','jpeg','webp']) {
    expect(fileProblem({ name: 'image.' + ext, size: 5 * 1024 * 1024 }, 0)).toBeNull()
    expect(fileProblem({ name: 'image.' + ext, size: 5 * 1024 * 1024 + 1 }, 0)).toMatch(/5 MiB/)
  }
  expect(fileProblem({ name: 'slides.pdf', size: 5 * 1024 * 1024 + 1 }, 0)).toBeNull()
  expect(fileProblem({ name: 'cover.webp', size: 5 * 1024 * 1024 }, 0)).toBeNull()
  expect(fileProblem({ name: 'cover.webp', size: 5 * 1024 * 1024 + 1 }, 0)).toMatch(/5 MiB/)
})

it('takes the first allowed video from share text and rejects unrelated hosts and credentials on submission', () => {
  const short = 'http://media.example.org/a/demo?share=1'
  expect(sharedVideo('58 标题 ' + short + ' 复制本条信息 https://www.video.example.com/b')).toBe(short)
  for (const video of ['', 'https://', 'ftp://media.example.org/a', 'https://u:p@media.example.org/a'])
    expect(submitErrors({ ...complete, video }, files)).toHaveProperty('video')
  for (const video of [short, 'https://www.video.example.com/explore/123'])
    expect(submitErrors({ ...complete, video }, files).video).toBeUndefined()
})
