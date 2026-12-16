import qrcode from 'qrcode-generator'
export const GROUP_LINK = 'https://example.com/community'
const code = qrcode(0, 'M')
code.addData(GROUP_LINK)
code.make()
export const GROUP_QR = code.createDataURL(6, 24)
