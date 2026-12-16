import { useEffect, useRef, useState } from 'react'
import * as ddc from './ddc'
import { acknowledgeReferral, referralCandidatesFor, scopeReferral } from './referral-entry'

// 合作伙伴邀请链接的自动归因：报名页挂载即把本页捕获的链接认领到当前账号（跨设备可恢复），
// 提交前 settle() 等待在途认领结束。没有手填入口；无效或停用的链接不拦普通报名——提交时
// 未消费的候选会交给后端解析（跳过无效候选、按顺序取第一个有效来源）。
export function useReferralClaim(userId) {
  const [locked, setLocked] = useState(false)
  const chain = useRef(Promise.resolve())

  // 认领成功（或服务端返回已提交锁定）即消费本页候选：来源已在服务端，
  // 重试或提交都不得从这份缓存重放。
  const bind = async code => {
    const claimed = await ddc.claimReferral(code)
    acknowledgeReferral(userId)
    if (claimed?.locked) setLocked(true)
  }

  const resolveTask = async () => {
    if (!userId) return
    setLocked(false)
    scopeReferral(userId)
    const local = referralCandidatesFor(userId)
    let pending = null
    try { pending = await ddc.referralPending() } catch { pending = null } // 读取失败不拦报名
    // 已提交的报名（含撤回后回到草稿）来源已固定；服务端为准，本页不留任何可再认领或再提交的东西。
    if (pending?.locked) { acknowledgeReferral(userId); setLocked(true); return }
    // 本页捕获的链接新的在前，逐个认领；无效或停用的换下一个候选，网络失败即止。
    for (const code of local.links) {
      try { await bind(code); return } catch (e) { if (e?.code !== 'REFERRAL_INVALID') return }
    }
  }
  useEffect(() => { const p = chain.current.then(resolveTask); chain.current = p.catch(() => {}) }, [userId])

  // 提交路径等待在途认领结束；从不拒绝——普通报名不被邀请来源阻塞。
  const settle = async () => { await chain.current }
  return { locked, settle }
}
