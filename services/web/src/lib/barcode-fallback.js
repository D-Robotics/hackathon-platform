import jsQR from 'jsqr'
import {
  BinaryBitmap,
  Code128Reader,
  DecodeHintType,
  HybridBinarizer,
  RGBLuminanceSource,
} from '@zxing/library'

const hints = new Map([[DecodeHintType.TRY_HARDER, true]])
const code128Reader = new Code128Reader()

function rgbaToLuminance(rgba, width, height) {
  const len = width * height
  const lum = new Uint8ClampedArray(len)
  for (let i = 0, j = 0; i < len; i++, j += 4) {
    // Fast BT.601 luma approximation: (R*77 + G*150 + B*29) >> 8
    lum[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8
  }
  return lum
}

function rotateLuminance90(lum, width, height) {
  const out = new Uint8ClampedArray(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[x * height + (height - 1 - y)] = lum[y * width + x]
    }
  }
  return out
}

function tryCode128(lum, width, height) {
  try {
    const source = new RGBLuminanceSource(lum, width, height)
    const bitmap = new BinaryBitmap(new HybridBinarizer(source))
    const res = code128Reader.decode(bitmap, hints)
    const text = res?.getText?.()?.trim()
    if (text) return text
  } catch {
    // No 1D barcode in this orientation
  } finally {
    code128Reader.reset()
  }
  return null
}

// Pure-JS QR + Code 128 decoder for iOS Safari / WeChat / community / browsers without BarcodeDetector.
// Physical DDC asset thermal labels use 1D CODE128 barcodes, so when `acceptBarcode` is true we
// check horizontal Code 128 first (~1-2ms), then QR, then 90°-rotated Code 128.
export function decodeImageData(imageData, acceptBarcode = false, checkRotated1D = false) {
  const { data, width, height } = imageData
  if (!width || !height) return null

  let lum = null
  if (acceptBarcode) {
    lum = rgbaToLuminance(data, width, height)
    const hit1d = tryCode128(lum, width, height)
    if (hit1d) return hit1d
  }

  const qr = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })
  if (qr?.data?.trim()) return qr.data.trim()

  if (acceptBarcode && checkRotated1D && lum) {
    const rot = rotateLuminance90(lum, width, height)
    return tryCode128(rot, height, width)
  }
  return null
}

export function createFallbackDetector({ acceptBarcode = false } = {}) {
  let canvas = null
  let ctx = null
  let frameCount = 0

  return {
    async detect(video) {
      const vw = video?.videoWidth || 0
      const vh = video?.videoHeight || 0
      if (!vw || !vh || (video.readyState !== undefined && video.readyState < 2)) return []

      const scale = vw > 960 ? 960 / vw : 1
      const w = Math.max(1, Math.round(vw * scale))
      const h = Math.max(1, Math.round(vh * scale))

      if (!canvas) {
        canvas = document.createElement('canvas')
        ctx = canvas.getContext('2d', { willReadFrequently: true })
      }
      if (!ctx) return []
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.drawImage(video, 0, 0, w, h)
      const imageData = ctx.getImageData(0, 0, w, h)
      frameCount++
      const rawValue = decodeImageData(imageData, acceptBarcode, acceptBarcode && frameCount % 2 === 0)
      return rawValue ? [{ rawValue }] : []
    },
  }
}
