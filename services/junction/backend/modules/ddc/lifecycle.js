const {fail}=require('./http')
async function assertActive(db, claims) {
 const p=await db.collection('userprofiles').findOne({userId:claims.sub})
 if(p?.ddcDisabled) fail(401,'平台账号已停用，请联系活动组织方','ACCOUNT_DISABLED')
 if((p?.ddcSessionVersion||0)!==(claims.sv||0)) fail(401,'登录已失效，请重新登录','SESSION_REVOKED')
 return p
}
const view=p=>({user:p.userId,disabled:!!p.ddcDisabled,version:p.ddcSessionVersion||0,reason:p.ddcDisabledReason||'',updatedAt:p.ddcLifecycleAt||null})
async function change(db,user,action,actor,reason,version) {
 if(!['disable','enable','revoke'].includes(action))fail(400,'账号操作无效')
 if(typeof reason!=='string'||!reason.trim()||reason.length>500)fail(400,'请填写操作原因（最多500字）')
 if(!Number.isInteger(version)||version<0)fail(400,'账号版本无效')
 const q={userId:user,...(version===0?{$or:[{ddcSessionVersion:0},{ddcSessionVersion:{$exists:false}}]}:{ddcSessionVersion:version})}
 const now=new Date(),set={ddcLifecycleAt:now}
 if(action==='disable')Object.assign(set,{ddcDisabled:true,ddcDisabledReason:reason.trim()})
 if(action==='enable')Object.assign(set,{ddcDisabled:false,ddcDisabledReason:''})
 const result=await db.collection('userprofiles').findOneAndUpdate(q,{$inc:{ddcSessionVersion:1},$set:set,$push:{ddcLifecycleHistory:{action,by:actor,reason:reason.trim(),at:now}}},{returnDocument:'after',includeResultMetadata:true})
 if(!result.value)fail(409,'账号状态已变化，请刷新后重试','VERSION_CONFLICT')
 return view(result.value)
}
async function authorize(db,actor,user){
 const event=await db.collection('events').findOne({slug:process.env.DDC_EVENT_SLUG||'hackathon-demo'})
 if(!event||!(await require('../event-permissions').resolve(db,event,actor)).admin)fail(403,'仅活动管理员可管理平台账号')
 if(typeof user!=='string'||user.length>200)fail(400,'账号无效')
 if(user===actor||user===event.owner||(event.organisers||[]).includes(user))fail(403,'不能通过此入口停用或撤销管理员账号')
 const p=await db.collection('userprofiles').findOne({userId:user});if(!p)fail(404,'账号不存在')
 return p
}
module.exports={assertActive,view,change,authorize}
