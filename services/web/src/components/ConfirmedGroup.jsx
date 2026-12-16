import validCommunityUrl from '../lib/community-url'
import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { Alert, Loading, Modal, useToast } from './ui'
import { errorMessage } from '../lib/api'
import * as ddc from '../lib/ddc'
import '../styles/confirmed-group.css'

export function ConfirmedGroupEntry({ onOpen }) {
 return <div className="card confirmed-group-entry">
  <div><h2>正式选手通知群</h2><p>重要通知和参赛对接将在活动群内进行。</p></div>
  <button type="button" className="btn btn--primary" onClick={onOpen}>加入正式选手通知群</button>
 </div>
}

export default function ConfirmedGroupDialog({ open, onClose }) {
 if (!open) return null
 return <GroupDialog onClose={onClose} />
}
function GroupDialog({ onClose }) {
 const [group,setGroup]=useState(null),[error,setError]=useState(null),[revision,setRevision]=useState(0),toast=useToast()
 useEffect(()=>{let active=true;setGroup(null);setError(null);Promise.resolve().then(ddc.confirmedGroup).then(value=>{if(active) validCommunityUrl(value?.link) ? setGroup(value) : setError(new Error('群链接无效'))},e=>{if(active)setError(e)});return()=>{active=false}},[revision])
 const image=useMemo(()=>{if(!group?.link)return null;const code=qrcode(0,'M');code.addData(group.link);code.make();return code.createDataURL(8,32)},[group?.link])
 const copy=async()=>{try{await navigator.clipboard.writeText(group.link);toast('通知群链接已复制')}catch{toast('复制失败，请使用“打开群链接”')}}
 return <Modal title="加入正式选手通知群" className="confirmed-group-dialog" onClose={onClose}>
  {error&&<Alert tone="danger" title="暂时无法加载通知群" action={<button type="button" className="btn btn--ghost btn--sm" onClick={()=>setRevision(n=>n+1)}>重试</button>}>{errorMessage(error)}</Alert>}
  {!group&&!error&&<Loading/>}
  {group&&<div className="confirmed-group-dialog__body">
   <p>{group.description}</p>
   <img src={image} alt="黑客松正式选手通知群二维码" width="240" height="240" />
   <div className="confirmed-group-dialog__actions"><button type="button" className="btn btn--primary btn--sm" onClick={copy}>复制通知群链接</button><a className="btn btn--ghost btn--sm" href={group.link} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a></div>
  </div>}
 </Modal>
}
