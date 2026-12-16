import validCommunityUrl from '../lib/community-url'
import { useMemo } from 'react'
import qrcode from 'qrcode-generator'
export default function GroupQr({ link }) {
 const image = useMemo(() => {
  try { if (!validCommunityUrl(link)) return null; const qr = qrcode(0, 'M'); qr.addData(link); qr.make(); return qr.createDataURL(6, 24) } catch { return null }
 }, [link])
 if (!image) return null
 return <a href={link} target="_blank" rel="noopener noreferrer" aria-label="加入正式选手通知群"><img src={image} alt="正式选手通知群二维码" width="180" height="180" style={{ display: 'block', maxWidth: '100%', height: 'auto', background: '#fff', borderRadius: 12 }} /></a>
}
