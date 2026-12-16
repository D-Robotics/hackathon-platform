export const BRAND_NAME = 'Hackathon Platform'

const PAGE_NAMES = {
  '/login': '登录',
  '/apply': '报名',
  '/me': '我的报名',
  '/team': '我的团队',
  '/project': '我的作品',
  '/project/guide': '作品提交指南',
  '/resources': '参赛资源',
  '/admin/resources': '参赛资源',
  '/devices': '硬件实验室',
  '/gallery': '项目展示',
  '/results': '结果公示',
  '/account': '个人中心',
  '/judging': '初评任务',
  '/judge-invite': '评委邀请',
  '/staff-invite': '工作人员邀请',
  '/admin': '报名审核',
  '/admin/overview': '总览',
  '/admin/traffic': '访问统计',
  '/admin/applications': '报名审核',
  '/admin/referrals': '合作伙伴链接',
  '/admin/guardians': '监护人确认',
  '/admin/applications/guardians': '监护人确认',
  '/admin/check-in': '现场签到',
  '/admin/teams': '团队与作品',
  '/admin/materials': '硬件实验室',
  '/admin/materials/labels': '标签打印',
  '/admin/judging': '评审管理',
  '/admin/members': '成员与权限',
  '/admin/settings': '活动设置',
}

function detailName(pathname) {
  if (pathname.startsWith('/admin/applications/')) return '报名详情'
  if (pathname.startsWith('/admin/teams/')) return '团队详情'
  if (pathname.startsWith('/gallery/')) return '作品详情'
  if (pathname.startsWith('/judging/')) return '作品评分'
  return null
}

// Browser tab title: bare brand on the homepage, "brand · page" everywhere else.
export function pageTitle(path) {
  const pathname = (path || '/').replace(/\/+$/, '') || '/'
  if (pathname === '/') return BRAND_NAME
  const name = PAGE_NAMES[pathname] || detailName(pathname)
  return name ? `${BRAND_NAME} · ${name}` : '页面不存在'
}
