import { Link } from 'react-router'
import { PUBLIC_GUIDES_ENABLED, HANDBOOK_ENABLED, SITE_HOME } from '../lib/config'
import { useState } from 'react'
import { Modal } from './ui'
import { GROUP_LINK, GROUP_QR } from '../lib/group'
import logo from '../assets/mark.svg'
export const HANDBOOK_URL = 'https://example.com/handbook'
export default function ResourceFooter() {
 const [channel, setChannel] = useState(null)
 if (!HANDBOOK_ENABLED && !PUBLIC_GUIDES_ENABLED) return null
 return <><footer className="resource-footer">
  <div className="resource-footer__brand"><img src={logo} alt="Hackathon Platform" /><span>一起动手创造</span></div>
  <nav aria-label="活动"><h2>活动</h2><a href={SITE_HOME}>黑客松首页</a></nav>
  <nav aria-label="帮助与指南"><h2>资源</h2>{HANDBOOK_ENABLED && <a href={HANDBOOK_URL} target="_blank" rel="noopener noreferrer">选手手册 <span aria-hidden="true">↗</span></a>}{PUBLIC_GUIDES_ENABLED && <Link to="/project/guide">作品提交指南</Link>}</nav>
  <nav aria-label="联系"><h2>联系</h2><button type="button" aria-haspopup="dialog" onClick={() => setChannel('community')}>活动话题群</button></nav>
 </footer>
 {channel && <Modal title="活动话题群" onClose={() => setChannel(null)}>
  <div className="resource-footer__qr"><img src={GROUP_QR} alt="活动黑客松话题群二维码" width="220" height="220" />
   <a className="btn btn--primary" href={GROUP_LINK} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a>
  </div>
 </Modal>}</>
}
