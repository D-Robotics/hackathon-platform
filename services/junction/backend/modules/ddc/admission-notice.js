module.exports = name => {
 const recipient = typeof name === 'string' && name.trim() || '选手'
 return `你好，${recipient}：

恭喜你通过黑客松报名审核！请在“我的报名”中确认是否参赛。活动时间、地点及后续安排请查看平台通知。
参赛交流群：${require('./confirmed-group').link}

黑客松组委会`
}
