// 由 DDC 流程（新版报名、组队、作品、评审）接管的活动。
// 用环境变量 DDC_EVENT_SLUG 指定，未设置时为测试活动 hackathon-demo。
// 每次调用时读取，便于测试脚本在运行时切换。
module.exports = {
    ddcEventSlug: () => process.env.DDC_EVENT_SLUG || 'hackathon-demo',
}
