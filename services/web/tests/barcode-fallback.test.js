import { describe, expect, it } from 'vitest'
import qrcode from 'qrcode-generator'
import JsBarcode from 'jsbarcode'
import { decodeImageData } from '../src/lib/barcode-fallback'

function makeBlankRgba(width, height) {
  const data = new Uint8ClampedArray(width * height * 4)
  data.fill(255)
  return { data, width, height }
}

function fillRectBlack(img, x0, y0, w, h) {
  const xEnd = Math.min(img.width, x0 + w)
  const yEnd = Math.min(img.height, y0 + h)
  for (let y = Math.max(0, y0); y < yEnd; y++) {
    for (let x = Math.max(0, x0); x < xEnd; x++) {
      const idx = (y * img.width + x) * 4
      img.data[idx] = 0
      img.data[idx + 1] = 0
      img.data[idx + 2] = 0
      img.data[idx + 3] = 255
    }
  }
}

function renderQrImage(text, cellSize = 6, margin = 20) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const size = count * cellSize + margin * 2
  const img = makeBlankRgba(size, size)
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        fillRectBlack(img, margin + c * cellSize, margin + r * cellSize, cellSize, cellSize)
      }
    }
  }
  return img
}

function renderCode128Image(text, { width = 480, height = 320, top = 146, barHeight = 76, moduleWidth = 2 } = {}) {
  const output = {}
  JsBarcode(output, text, { format: 'CODE128', displayValue: false })
  const bars = output.encodings[0].data
  const img = makeBlankRgba(width, height)
  const left = Math.floor((width - bars.length * moduleWidth) / 2)
  for (let i = 0; i < bars.length; i++) {
    if (bars[i] === '1') {
      fillRectBlack(img, left + i * moduleWidth, top, moduleWidth, barHeight)
    }
  }
  return img
}

function rotateRgba90(img) {
  const out = makeBlankRgba(img.height, img.width)
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const src = (y * img.width + x) * 4
      const dstX = img.height - 1 - y
      const dstY = x
      const dst = (dstY * out.width + dstX) * 4
      out.data[dst] = img.data[src]
      out.data[dst + 1] = img.data[src + 1]
      out.data[dst + 2] = img.data[src + 2]
      out.data[dst + 3] = 255
    }
  }
  return out
}

describe('pure-JS mobile camera barcode & QR fallback (iOS Safari / WeChat / community)', () => {
  it('decodes participant personal QR codes accurately', () => {
    const token = 'DDC:U:ABCDEFGHJKLMNPQRSTUVWX'
    const img = renderQrImage(token)
    expect(decodeImageData(img, false, false)).toBe(token)
    expect(decodeImageData(img, true, false)).toBe(token)
  })

  it('decodes DDC thermal label CODE128 alphanumeric asset codes and 30-digit numeric barcodes', () => {
    const label1 = renderCode128Image('BOARD-A-008')
    expect(decodeImageData(label1, true, false)).toBe('BOARD-A-008')

    const numeric30 = '920301204123456789012345678901'
    const label2 = renderCode128Image(numeric30)
    expect(decodeImageData(label2, true, false)).toBe(numeric30)
  })

  it('decodes off-center CODE128 barcodes and 90-degree rotated barcodes, while ignoring 1D codes in QR-only mode', () => {
    const offCenter = renderCode128Image('ARM-X-003', { width: 640, height: 480, top: 52, barHeight: 72 })
    expect(decodeImageData(offCenter, false, true)).toBeNull()
    expect(decodeImageData(offCenter, true, false)).toBe('ARM-X-003')

    const rotated = rotateRgba90(renderCode128Image('CAM-DEPTH-02'))
    expect(decodeImageData(rotated, true, true)).toBe('CAM-DEPTH-02')
  })
})
