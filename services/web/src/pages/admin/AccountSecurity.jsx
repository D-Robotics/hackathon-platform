import {useEffect,useState} from 'react'
import {Alert,ConfirmDialog,Field} from '../../components/ui'
import {get,post,errorMessage} from '../../lib/api'
const LABELS={disable:'停用账号',enable:'恢复账号',revoke:'撤销全部会话'}
export default function AccountSecurity({user}) {
 const [state,setState]=useState(null),[error,setError]=useState(null),[action,setAction]=useState(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState('')
 const load=()=>get('/api/ddc/accounts/state?'+new URLSearchParams({user})).then(setState).catch(setError)
 useEffect(()=>{load()},[user])
 async function submit(){setBusy(true);setError(null);try{const result=await post('/api/ddc/accounts/state',{user,action,reason,version:state.version});setState(result);setDone(LABELS[action]+'成功');setAction(null)}catch(e){setError(e);if(e.code==='VERSION_CONFLICT')await load()}finally{setBusy(false)}}
 return <section className="stack-sm"><h3>平台账号状态</h3>{state&&<><p>{state.disabled?'已停用':'正常'}{state.reason&&` · ${state.reason}`}</p><div className="row">{([state.disabled?'enable':'disable','revoke']).map(a=><button key={a} type="button" className={`btn btn--sm ${a==='disable'?'btn--danger':'btn--ghost'}`} onClick={()=>{setAction(a);setReason('');setError(null);setDone('')}}>{LABELS[a]}</button>)}</div></>}
 {done&&<p role="status">{done}</p>}{error&&!action&&<Alert tone="danger" title="账号状态操作失败">{errorMessage(error)}</Alert>}
 <ConfirmDialog open={!!action} title={LABELS[action]} confirmLabel={LABELS[action]} tone={action==='disable'?'danger':'primary'} busy={busy} confirmDisabled={!reason.trim()} onConfirm={submit} onCancel={()=>setAction(null)}><p>{action==='disable'?'该账号将立即无法访问平台，全部设备需要退出。':action==='enable'?'恢复后需要重新登录，旧登录凭证仍然无效。':'该账号在所有设备上的登录将失效，之后可重新登录。'}</p><Field label="操作原因" required><textarea className="textarea" value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></Field>{error&&<Alert tone="danger" title="操作失败">{errorMessage(error)}</Alert>}</ConfirmDialog></section>
}
