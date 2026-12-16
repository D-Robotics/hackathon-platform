import JsBarcode from 'jsbarcode'
import logoUrl from '../assets/mark.svg'

export const LABEL_WIDTH = 480
export const LABEL_HEIGHT = 320
const encoder = new TextEncoder()
const center = LABEL_WIDTH / 2
const contentWidth = LABEL_WIDTH - 40
const chinese = '"PingFang SC", "Microsoft YaHei", sans-serif'
const mono = '"Menlo", "Consolas", monospace'
const returnNotice = '请按活动要求及时归还'

const MODEL_MAX_FONT = 34
const MODEL_MIN_FONT = 16
const MODEL_BOLD_THRESHOLD = 24
const ID_MAX_FONT = 20
const ID_MIN_FONT = 14

function barcodePattern(code) {
  if (!/^[\x20-\x7e]+$/.test(code)) return ''
  const output = {}
  JsBarcode(output, code, { format: 'CODE128', displayValue: false })
  const pattern = output.encodings[0].data
  // Reserve ten empty modules on both sides and keep the thinnest bar two print dots wide.
  return (pattern.length + 20) * 2 <= contentWidth ? pattern : ''
}

function drawSingleLine(ctx, value, y, { maxWidth = contentWidth, maxSize, minSize, font, boldThreshold = 0 }) {
  let size = minSize
  for (let candidate = maxSize; candidate >= minSize; candidate--) {
    const weight = boldThreshold && candidate >= boldThreshold ? 600 : 400
    ctx.font = `${weight} ${candidate}px ${font}`
    if (ctx.measureText(value).width <= maxWidth) {
      size = candidate
      break
    }
  }
  const weight = boldThreshold && size >= boldThreshold ? 600 : 400
  ctx.font = `${weight} ${size}px ${font}`
  ctx.save()
  ctx.textBaseline = 'middle'
  if (ctx.measureText(value).width <= maxWidth) {
    ctx.fillText(value, center, y)
  } else {
    ctx.fillText(value, center, y, maxWidth)
  }
  ctx.restore()
}

export function drawAssetLabel(canvas, asset, model, logo) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('浏览器无法生成标签图像')
  canvas.width = LABEL_WIDTH
  canvas.height = LABEL_HEIGHT
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, LABEL_WIDTH, LABEL_HEIGHT)
  ctx.fillStyle = '#000'
  ctx.textAlign = 'center'
  if (logo) {
    const width = 64
    ctx.save()
    ctx.filter = 'grayscale(1) contrast(8)'
    ctx.drawImage(logo, (LABEL_WIDTH - width) / 2, 12, width, width * logo.naturalHeight / logo.naturalWidth)
    ctx.restore()
  } else {
    ctx.font = `28px ${chinese}`
    ctx.fillText('Hackathon Platform', center, 63)
  }

  const modelText = String(model || '设备').trim().replace(/\s+/g, ' ') || '设备'
  drawSingleLine(ctx, modelText, 118, {
    maxSize: MODEL_MAX_FONT,
    minSize: MODEL_MIN_FONT,
    font: chinese,
    boldThreshold: MODEL_BOLD_THRESHOLD,
  })

  const code = String(asset.code)
  const bars = barcodePattern(code) || barcodePattern(asset.barcode || '')
  if (!bars) throw new Error('无法生成设备一维码，请刷新库存后重试')
  const left = Math.floor((LABEL_WIDTH - bars.length * 2) / 2)
  for (let i = 0; i < bars.length; i++) {
    if (bars[i] === '1') ctx.fillRect(left + i * 2, 146, 2, 76)
  }

  drawSingleLine(ctx, code, 241, {
    maxSize: ID_MAX_FONT,
    minSize: ID_MIN_FONT,
    font: mono,
  })

  ctx.fillRect(20, 263, 440, 3)
  ctx.font = `400 24px ${chinese}`
  ctx.fillText(returnNotice, center, 295)
  return canvas
}

export function loadLabelLogo() { return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('无法加载活动标识')); image.src = logoUrl }) }

// TSPL BITMAP uses zero bits for printed dots, MSB first; 480 dots = 60 bytes per row.
export function packMonochrome(rgba, width = LABEL_WIDTH, height = LABEL_HEIGHT) {
  if (width % 8 || rgba.length !== width * height * 4) throw new Error('标签图像尺寸不正确')
  const out = new Uint8Array(width / 8 * height); out.fill(255)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4, alpha = rgba[p + 3] / 255
    const lum = (rgba[p] * .299 + rgba[p + 1] * .587 + rgba[p + 2] * .114) * alpha + 255 * (1 - alpha)
    if (lum < 160) out[y * (width / 8) + (x >> 3)] &= ~(0x80 >> (x & 7))
  }
  return out
}
export async function buildPrinterFile(assets, model) {
  if (!assets.length) throw new Error('请先选择设备')
  if (assets.length > 500) throw new Error('一次最多打印 500 张，请分批选择')
  const logo = await loadLabelLogo(); if (document.fonts?.ready) await document.fonts.ready
  const parts = []
  for (const asset of assets) {
    const canvas = drawAssetLabel(document.createElement('canvas'), asset, model, logo)
    const rgba = canvas.getContext('2d').getImageData(0, 0, LABEL_WIDTH, LABEL_HEIGHT).data
    parts.push(encoder.encode('SIZE 60 mm,40 mm\r\nCLS\r\nBITMAP 0,0,60,320,0,'), packMonochrome(rgba), encoder.encode('\r\nPRINT 1,1\r\n'))
  }
  return new Blob(parts, { type: 'application/octet-stream' })
}
