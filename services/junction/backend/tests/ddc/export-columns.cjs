const assert = require('node:assert/strict')
const { headers, row } = require('../../modules/ddc/export-columns')
const retired = ['当前所在城市（默认差旅出发城市）', '你需要哪些差旅安排？', '实际出发城市（与当前城市不同时填写）', '往返交通预估费用（元）', '饮食、住宿或行程上的特殊需求']
for (const title of retired) assert.ok(!headers.includes(title), title)
const old = { _id: 'old', status: 'pending', ddcApplication: { schemaVersion: 2, name: '旧报名', attendance: '需根据正式日程确认', position: '机械工程', rdkUsage: '跑过示例或做过基础调试', roboticsExperience: '做过组装、调试或课程实验', rdkExperience: '做过 开发工具 实机项目', truthConsent: true, dataConsent: true, publicityConsent: true, confirmedAt: '2030-10-12T06:26:00.000Z', city: '保留的历史城市', travel: '历史差旅', departureCity: '历史出发地', travelCost: 345, specialNeeds: '历史需求' } }
const before = JSON.stringify(old), values = row(old)
assert.equal(values.length, headers.length)
assert.equal(values[headers.indexOf('真实姓名')], '旧报名')
assert.equal(values[headers.indexOf('职位 / 专业')], '机械工程')
assert.equal(values[headers.indexOf('你用过开发板吗？')], '基础使用过')
assert.equal(values[headers.indexOf('你做过机器人项目吗？')], '基础实践过')
assert.equal(values[headers.indexOf('开发工具 / 机器人开发经验（原表单）')], '做过 开发工具 实机项目')
// Stored enums stay untouched; optionLabels show the same values the details pages use.
assert.equal(values[headers.indexOf('能否全程参赛？')], '还需确认时间')
assert.equal(old.ddcApplication.attendance, '需根据正式日程确认')
// The retired three keep their own columns for records filed on the old form, and the old
// confirmation time keeps its own labelled column; neither maps onto the new policy.
assert.equal(values[headers.indexOf('真实性与报名审核确认（原表单）')], '已确认')
assert.equal(values[headers.indexOf('报名信息使用同意（原表单）')], '已确认')
assert.equal(values[headers.indexOf('公开项目展示与宣传授权（原表单）')], '已确认')
assert.ok(values[headers.indexOf('授权确认时间（原表单）')])
assert.equal(values[headers.indexOf('个人信息保护确认')], '')
assert.equal(values[headers.indexOf('个人信息保护确认版本')], '')
assert.equal(values[headers.indexOf('个人信息保护确认时间')], '')
assert.ok(!values.some(v => ['保留的历史城市', '历史差旅', '历史出发地', 345, '历史需求'].includes(v)))
assert.equal(JSON.stringify(old), before, 'export must not mutate historical answers')
assert.ok(headers.includes('报名渠道') && headers.includes('合作伙伴') && headers.includes('年龄段'))
// An r49 record confirmed the privacy policy only: the cell names 个人信息保护政策,
// never the team-works authorization that version did not carry.
const now = { _id: 'now', status: 'pending', ddcApplication: { schemaVersion: 2, name: '新报名', attendance: '无法全程参加', attendanceReason: '周日晚有航班', privacyConsent: true, privacyConsentVersion: '2030-11-02-r49', privacyConsentAt: '2030-11-02T10:00:00.000Z' } }
const current = row(now)
assert.equal(current[headers.indexOf('能否全程参赛？')], '无法全程参加')
assert.equal(current[headers.indexOf('参赛时间说明')], '周日晚有航班')
assert.equal(current[headers.indexOf('个人信息保护确认')], '已确认（个人信息保护政策）')
assert.equal(current[headers.indexOf('个人信息保护确认版本')], '2030-11-02-r49')
assert.equal(current[headers.indexOf('个人信息保护确认时间')], '2030-11-02 18:00')
assert.equal(current[headers.indexOf('真实性与报名审核确认（原表单）')], '')
assert.equal(current[headers.indexOf('授权确认时间（原表单）')], '')
// From r50 one confirmation carries both agreements, so the same column names them both.
const r50 = { _id: 'r50', status: 'pending', ddcApplication: { schemaVersion: 2, name: '双协议报名', attendance: '计划全程参加', privacyConsent: true, privacyConsentVersion: 'legacy-r50', privacyConsentAt: '2030-11-02T12:00:00.000Z' } }
const r50Values = row(r50)
assert.equal(r50Values[headers.indexOf('个人信息保护确认')], '已确认（个人信息保护协议与团队作品授权协议）')
assert.equal(r50Values[headers.indexOf('个人信息保护确认版本')], 'legacy-r50')
// The retired fourth robotics tier exports under the same 实际做过项目 title while the record keeps its enum.
const fourth = { _id: 'fourth', status: 'pending', ddcApplication: { schemaVersion: 2, name: '第四档报名', roboticsExperience: '独立完成或主导过机器人项目' } }
assert.equal(row(fourth)[headers.indexOf('你做过机器人项目吗？')], '实际做过项目')
assert.equal(fourth.ddcApplication.roboticsExperience, '独立完成或主导过机器人项目')
console.log('PASS export excludes retired travel fields, keeps the old three consent columns labelled, names the confirmed agreements per policy version, adds policy version, policy time and attendance reason')
const r51 = { _id:'r51', status:'pending', ddcApplication:{ schemaVersion:2, privacyConsent:true, privacyConsentVersion:'demo-v1' } }
assert.equal(row(r51)[headers.indexOf('个人信息保护确认')], '已确认（个人信息保护协议）')
