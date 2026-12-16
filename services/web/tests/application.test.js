import { describe, expect, it } from 'vitest'
import { draftErrors, formFrom, nextSteps, optionLabel, selectOptionFor, statusBadge, stepOf, submitErrors } from '../src/lib/application'
import { toLocalInput } from '../src/lib/format'
import { settingsChanges } from '../src/pages/admin/Settings'

const complete = {
  ...formFrom({}), name: '选手甲', phone: '+86 139-0000-0000', email: 'xu@example.com', position: '嵌入式工程', skills: ['嵌入式'], experience: 'e', priorWork: 'p', idea: 'i', onsiteWork: 'o', link: '主页 https://example.com/xu', team: '寻找队友',
  schemaVersion:2,ageGroup:'18—30 岁',city:'示例城市',rdkUsage:'用开发工具做过项目',roboticsExperience:'参与完成过机器人项目',projectBasis:'暂无项目（从零开发或现场组队）',travel:'交通与住宿均自行安排',privacyConsent:true,rdkPlan: 'r', aiNativePlan: 'a', hardwareNeeds: 'h', attendance: '计划全程参加',
}

describe('application form rules', () => {
  it('builds the editable form from an ApplicationView', () => {
    const form = formFrom({ name: '选手甲', skills: ['嵌入式'], team: 'x', status: 'draft', timeline: [] })
    expect(form).toMatchObject({ name: '选手甲', skills: ['嵌入式'], team: '', attendance: '' })
    expect(form).not.toHaveProperty('status')
    expect(form).not.toHaveProperty('timeline')
    // 组队意向不再预选：新表单为空，须本人选择；已保存的有效选项保持选中。
    expect(formFrom({}).team).toBe('')
    expect(formFrom({ team: '已有意向伙伴' }).team).toBe('已有意向伙伴')
  })

  it('requires an explicit team choice on submit', () => {
    expect(submitErrors({ ...complete, team: '' })).toHaveProperty('team', '请填写目前的组队情况')
  })

  it('keeps the retired combined experience answer when editing an older draft', () => {
    const form = formFrom({ schemaVersion: 2, rdkExperience: '做过 开发工具 实机项目', status: 'draft' })
    expect(form.rdkExperience).toBe('做过 开发工具 实机项目')
    expect(form.rdkUsage).toBe('')
    // The retired fourth 开发工具 tier reopens on the closest current option, not a missing value.
    expect(formFrom({ schemaVersion: 2, rdkUsage: '在多个项目中使用过开发工具' }).rdkUsage).toBe('用开发工具做过项目')
  })

  it('accepts a complete form with consent, mirroring POST submit', () => {
    expect(submitErrors(complete, true)).toEqual({})
  })

  it('keeps a stored fourth-tier robotics answer while showing the three current tiers', () => {
    // 三档新标题对应未变的存储枚举；旧第四档同样展示为 实际做过项目。
    expect(optionLabel('roboticsExperience', '还没做过')).toBe('没有做过')
    expect(optionLabel('roboticsExperience', '做过组装、调试或课程实验')).toBe('基础实践过')
    expect(optionLabel('roboticsExperience', '参与完成过机器人项目')).toBe('实际做过项目')
    expect(optionLabel('roboticsExperience', '独立完成或主导过机器人项目')).toBe('实际做过项目')
    // 表单值保持原枚举：查看、自动保存和编辑其他字段都不改写已存答案。
    const form = formFrom({ schemaVersion: 2, roboticsExperience: '独立完成或主导过机器人项目' })
    expect(form.roboticsExperience).toBe('独立完成或主导过机器人项目')
    // 编辑表单把它高亮在最接近的第三项上；本人主动选择才存入现行枚举。
    expect(selectOptionFor('roboticsExperience', form.roboticsExperience)).toBe('参与完成过机器人项目')
    expect(selectOptionFor('roboticsExperience', '做过组装、调试或课程实验')).toBe('做过组装、调试或课程实验')
    // 旧值可保存、可提交；未知值仍然拒绝。
    expect(draftErrors({ ...complete, roboticsExperience: '独立完成或主导过机器人项目' })).toEqual({})
    expect(submitErrors({ ...complete, roboticsExperience: '独立完成或主导过机器人项目' }, true)).toEqual({})
    expect(draftErrors({ ...complete, roboticsExperience: '老手' })).toHaveProperty('roboticsExperience', '请选择有效选项')
  })

  it('flags each missing requirement and maps it to its step', () => {
    const errors = submitErrors({ ...complete, hardwareNeeds: ' ', phone: '12', email: '', link: '', skills: [],rdkUsage:'',roboticsExperience:'',privacyConsent:false }, false)
    expect(Object.keys(errors).sort()).toEqual(['email', 'hardwareNeeds', 'link', 'phone', 'privacyConsent', 'rdkUsage', 'roboticsExperience', 'skills'])
    expect(stepOf('phone')).toBe(0)
    expect(stepOf('email')).toBe(0)
    expect(stepOf('skills')).toBe(1)
    expect(stepOf('rdkUsage')).toBe(1)
    expect(stepOf('roboticsExperience')).toBe(1)
    expect(stepOf('hardwareNeeds')).toBe(2)
    expect(stepOf('attendanceReason')).toBe(3)
    expect(stepOf('privacyConsent')).toBe(4)
  })

  it('blocks only invalid content for drafts', () => {
    expect(draftErrors({ ...formFrom({}), name: '', email: '', link: '' })).toEqual({})
    expect(draftErrors({ ...formFrom({}), link: 'javascript:alert(1)' })).toHaveProperty('link')
    expect(draftErrors({ ...formFrom({}), link: 'https://user:pw@example.com' })).toHaveProperty('link')
    expect(draftErrors({ ...formFrom({}), idea: 'x'.repeat(3001) })).toHaveProperty('idea')
    expect(draftErrors({ ...formFrom({}), position: 'x'.repeat(201) })).toHaveProperty('position')
    expect(draftErrors({ ...formFrom({}), email: 'not-an-email' })).toHaveProperty('email')
  })

  it('labels participant and admin statuses alike', () => {
    expect(statusBadge('submitted', null).label).toBe('待审核')
    expect(statusBadge('pending', 'interview').label).toBe('待审核')
    expect(statusBadge('pending', 'waitlist').tone).toBe('waitlist')
    expect(statusBadge('incomplete').label).toBe('草稿')
    expect(statusBadge('checkedIn').label).toBe('已签到')
    expect(nextSteps('accepted')).toEqual(['确认参赛', '现场签到'])
    expect(nextSteps('rejected')).toEqual(['修改报名资料', '报名审核'])
    expect(statusBadge('rejected').label).toBe('未通过')
    // 培训只作为赛前安排展示，出现在待办流程里，但永不是当前进行中的步骤。
    expect(nextSteps('draft')).toEqual(['提交申请', '报名审核', '赛前培训', '录取与确认参赛', '现场签到'])
    expect(nextSteps('draft')[0]).toBe('提交申请')
    expect(nextSteps('submitted', 'interview')[0]).toBe('审核结果')
  })
})

describe('settings changes', () => {
  const loaded = { registrationStartTime: '2030-10-30T00:00:00.000Z', registrationEndTime: '2030-11-10T15:59:00.000Z', published: true, galleryOpen: false, version: 2 }
  const form = { ddcAdmissionTitle: '', ddcAdmissionBody: '', ddcAdmissionGroupLink: '', ddcRejectionTitle: '', ddcRejectionBody: '', ddcWaitlistTitle: '', ddcWaitlistBody: '', registrationStartTime: '', registrationEndTime: '', submissionsStartTime: '', submissionsEndTime: '', published: true, galleryOpen: false }
  const local = iso => toLocalInput(iso)
  const base = { ...form, registrationStartTime: local(loaded.registrationStartTime), registrationEndTime: local(loaded.registrationEndTime) }

  it('sends nothing when nothing changed, and only switches that changed', () => {
    expect(settingsChanges(loaded, base).changes).toEqual({})
    expect(settingsChanges(loaded, { ...base, galleryOpen: true }).changes).toEqual({ galleryOpen: true })
  })

  it('sends the whole period when one end changes', () => {
    const { changes, errors } = settingsChanges(loaded, { ...base, registrationEndTime: local('2030-11-20T15:59:00.000Z') })
    expect(errors).toEqual({})
    expect(changes).toEqual({ registrationStartTime: '2030-10-30T00:00:00.000Z', registrationEndTime: '2030-11-20T15:59:00.000Z' })
  })

  it('rejects incomplete or reversed periods', () => {
    expect(settingsChanges(loaded, { ...base, submissionsStartTime: local('2030-11-28T00:00:00.000Z') }).errors).toHaveProperty('submissionsEndTime', '请填写结束时间')
    expect(settingsChanges(loaded, { ...base, registrationEndTime: local('2030-10-01T00:00:00.000Z') }).errors).toHaveProperty('registrationEndTime')
  })
})
