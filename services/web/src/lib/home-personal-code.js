import qrcode from 'qrcode-generator'
// The site has no React root. Use the same authenticated identity API and 2-minute lifetime.
export function openHomePersonalCode({ endpoint, token, name }) {
  const previous = document.activeElement
  const dialog = document.createElement('dialog')
  dialog.className = 'home-personal-code'
  dialog.setAttribute('aria-label', '我的个人码')
  dialog.innerHTML = '<header><h2>我的个人码</h2><button type="button" aria-label="关闭">×</button></header><p class="identity-caption">Hackathon Platform / IDENTITY</p><h3></h3><div class="identity-qr" role="img" aria-label="个人码二维码"></div><p role="status">正在获取有效个人码…</p><progress max="120" aria-label="个人码剩余有效时间"></progress><p class="identity-note">个人码用于识别身份，签到与设备领取资格以当前审核状态为准。</p>'
  dialog.querySelector('h3').textContent = name
  const qr = dialog.querySelector('.identity-qr'), status = dialog.querySelector('[role=status]'), progress = dialog.querySelector('progress')
  let deadline = 0, pending = false, stopped = false, retryAt = 0
  const controller = new AbortController()
  async function refresh() {
    if (pending || stopped || document.hidden) return
    pending = true
    const started = Date.now()
    try {
      const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal })
      if (!response.ok) throw Error('个人码暂不可用')
      const badge = await response.json()
      if (stopped) return
      const lifetime = Math.min(120000, Date.parse(badge.expiresAt) - Date.parse(badge.serverTime))
      if (!badge.code || !Number.isFinite(lifetime) || lifetime <= Date.now() - started) throw Error('个人码已过期')
      deadline = started + lifetime
      const code = qrcode(0, 'M'); code.addData(badge.code); code.make()
      qr.innerHTML = code.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
    } catch { if (!stopped) { qr.replaceChildren(); status.textContent = '个人码刷新失败，正在重试…'; retryAt = Date.now() + 3000 } }
    finally { pending = false }
  }
  function tick() {
    if (stopped) return
    const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
    progress.value = remaining
    if (remaining) status.textContent = `剩余 ${remaining} 秒 · 自动刷新`
    else { qr.replaceChildren(); if (Date.now() >= retryAt) void refresh() }
  }
  const resume = () => { deadline = 0; qr.replaceChildren(); tick() }
  function close() { dialog.close() }
  function dispose() { if (stopped) return; stopped = true; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', resume); window.removeEventListener('online', resume); dialog.remove(); previous?.focus() }
  dialog.querySelector('button').onclick = close
  dialog.addEventListener('close', dispose, { once: true })
  document.body.append(dialog); dialog.showModal()
  const timer = setInterval(tick, 250)
  document.addEventListener('visibilitychange', resume); window.addEventListener('online', resume)
  void refresh()
  return dispose
}
