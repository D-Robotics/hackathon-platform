const {displayName: profileName}=require('../ddc/display-name')
const {ObjectId,crypto,fail,id,text,staff,eligible}=require('./common')
module.exports=function teamCommands(db){
 const teams=db.collection('teams'),projects=db.collection('projects')
 const mine=(c,s)=>teams.findOne({event:c.event._id,$or:[{owner:c.user},{members:c.user}]},{session:s})
 // A team is permanently locked once a submit went through: the current flag, a still-published
 // project, a submitted entry surviving in history (even after a status revert) or a frozen roster.
 const submittedFilter={$or:[{ddcPublicationStatus:'published'},{'ddcHistory.action':'submitted'},{ddcRegistrationBaseline:{$exists:true}}]}
 async function lockedIds(event,ids,s){ids=[...new Set((ids||[]).map(String))];if(!ids.length)return new Set();const rows=await projects.find({event,team:{$in:ids.map(v=>new ObjectId(v))},...submittedFilter},{session:s,projection:{team:1}}).toArray();return new Set(rows.map(r=>String(r.team)))}
 const boothView=b=>b&&typeof b.code==='string'?{code:b.code,zone:b.zone||''}:null
 // Current booth per project, resolved through the project's team; never invents one.
 async function booths(event,projectIds,s){const ids=[...new Set((projectIds||[]).map(v=>String(v)))];if(!ids.length)return new Map();const ps=await projects.find({event,_id:{$in:ids.map(v=>new ObjectId(v))}},{session:s,projection:{_id:1,team:1}}).toArray();const ts=await teams.find({event,_id:{$in:ps.map(p=>p.team)}},{session:s,projection:{_id:1,ddcBooth:1}}).toArray();const map=new Map();for(const p of ps){const t=ts.find(x=>String(x._id)===String(p.team));map.set(String(p._id),boothView(t&&t.ddcBooth))}return map}
 const recruitment=d=>{if(d.recruitment===undefined)return undefined;if(typeof d.recruitment!=='string')fail(400,'招募说明格式错误');const v=d.recruitment.trim();if(v.length>300)fail(400,'招募说明最多 300 字');return v}
 const memberRoles=(d,current)=>{if(d.memberRoles===undefined)return undefined;if(!Array.isArray(d.memberRoles)||d.memberRoles.length>4)fail(400,'成员分工最多四项');const out=[];for(const r of d.memberRoles){if(!r||typeof r!=='object'||Array.isArray(r))fail(400,'成员分工格式错误');const user=typeof r.user==='string'?r.user.trim():'',role=typeof r.role==='string'?r.role.trim():'';if(!user||user.length>200||!role||role.length>100)fail(400,'成员分工格式错误');if(!current.includes(user))fail(400,'成员分工仅限当前队员');out.push({user,role})}if(new Set(out.map(r=>r.user)).size!==out.length)fail(400,'成员分工不能重复');return out}
 async function confirmed(c,u,s){const access=await require('../event-permissions').resolve(db,c.event,u,s);if(access.admin||access.worker)fail(403,'管理员或工作人员不能加入参赛团队');const r=await db.collection('registrations').findOne({event:c.event._id,user:u,status:{$in:['confirmed','checkedIn']}},{session:s});if(!r)fail(403,'申请人尚未确认参赛');if(await db.collection('ddc_judges').findOne({event:c.event._id,user:u},{session:s}))fail(403,'评委不能加入参赛团队')}
 // Organiser overrides must not orphan hardware: a device reserved or out, or an open request,
 // held by these users or counted against this team's quota blocks the change.
 async function hardwareHeld(event,users,teamId,s){const quota=teamId?[{quotaTeamId:String(teamId)}]:[];return !!(await db.collection('material_assets').findOne({event,state:{$in:['reserved','loaned']},$or:[{holder:{$in:users}},...quota]},{session:s})||await db.collection('material_requests').findOne({event,active:true,$or:[{user:{$in:users}},...quota]},{session:s}))}
 // Members hear about organiser changes to their team through their 站内通知.
 async function notify(event,users,type,title,body,s){const now=new Date(),rows=[...new Set(users)].map(user=>({event,user,type,title,body,read:false,createdAt:now}));if(rows.length)await db.collection('ddc_notifications').insertMany(rows,{session:s})}
 async function nameOf(u,s){const p=await db.collection('userprofiles').findOne({userId:u},{session:s,projection:{firstName:1,lastName:1,ddcDisplayName:1}});return profileName(p,u)}
 const reservations=db.collection('ddc_project_id_reservations')
 async function retireProjectId(event,team,reason,fallbackPid,session){
  const projectId=team.ddcProjectId || fallbackPid
  if(!projectId)return
  const now=new Date()
  await reservations.updateOne({_id:projectId,event,teamId:team._id},{
   $set:{status:'disbanded',reason,disbandedAt:now,teamName:team.name},
   $setOnInsert:{event,teamId:team._id,createdAt:team.createdAt || now}
  },{upsert:true,session})
 }
 const exchange=require('./team-exchange')(db,{lockedIds,hardwareHeld,notify,nameOf,retireProjectId})
 return {mine,lockedIds,booths,run:async(c,command,d,s,replay)=>{
  if(!c.staff)eligible(c)
  if(command==='team.create'){
   eligible(c);if(replay)return replay
   if(await mine(c,s))fail(409,'你已经有团队')
   const name=text(d.name,50),description=text(d.description||'',1000,true)
   if(await teams.findOne({event:c.event._id,name},{session:s}))fail(409,'队名已使用，请更换')
   const rec=recruitment(d),roles=memberRoles(d,[c.user])
   const projectId=new ObjectId(),now=new Date()
   const t={_id:new ObjectId(),ddcProjectId:projectId,event:c.event._id,owner:c.user,members:[],name,description,recruitment:rec!==undefined?rec:'',ddcMemberRoles:roles||[],code:'DDC-'+crypto.randomBytes(12).toString('hex'),complete:false,candidates:[],teamRoles:[],createdAt:now,updatedAt:now}
   await teams.insertOne(t,{session:s})
   await reservations.insertOne({_id:projectId,event:c.event._id,teamId:t._id,teamName:name,status:'active',createdAt:now},{session:s})
   await teams.updateMany({event:c.event._id},{$pull:{candidates:{userId:c.user}}},{session:s});return{id:String(t._id),projectId:String(projectId)}
  }
  const t=await teams.findOne({_id:id(d.teamId),event:c.event._id},{session:s});if(!t)fail(404,'团队不存在')
  if(command==='team.setBooth'){
   // Authorisation precedes replay, so a revoked admin cannot replay a stored staff result.
   staff(c);if(replay)return replay
   const raw=typeof d.code==='string'?d.code.trim().toUpperCase():null;if(raw===null)fail(400,'请填写展位编号')
   if(!raw){await teams.updateOne({_id:t._id},{$unset:{ddcBooth:''},$set:{updatedAt:new Date()}},{session:s});return{id:String(t._id),booth:null}}
   if(!/^[A-Z0-9-]{1,30}$/.test(raw))fail(400,'展位编号须为 1–30 位字母、数字或连字符')
   const zone=typeof d.zone==='string'?d.zone.trim():'';if(zone.length>30)fail(400,'展区名称最多 30 字')
   await teams.updateOne({_id:t._id},{$set:{ddcBooth:{code:raw,zone},updatedAt:new Date()}},{session:s});return{id:String(t._id),booth:{code:raw,zone}}
  }
  const captain=()=>{if(t.owner!==c.user&&!c.staff)fail(403,'仅队长或管理员可以处理')}
  if(['team.edit','team.accept','team.reject','team.transfer','team.lock'].includes(command))captain()
  // Organiser overrides for no-shows and abandoned teams; they also work on locked teams.
  const override=['team.removeMember','team.disband'].includes(command)
  if(override&&!c.staff)fail(403,'仅活动管理员可以移出成员或解散团队')
  if(command==='team.leave'&&t.owner!==c.user&&!(t.members||[]).includes(c.user))fail(403,'你不在该团队')
  if(replay)return replay
  // Submission locks membership and identity for good; only a candidate withdrawing their own
  // application, and booth logistics for staff, stay available.
  if((await lockedIds(c.event._id,[t._id],s)).has(String(t._id))||t.ddcLockedAt){if(command!=='team.cancel')fail(409,'作品已提交，团队信息与成员已永久锁定')}
  if(t.complete&&!override&&!['team.lock','team.cancel','team.reject'].includes(command))fail(409,'该团队已锁定')
  const update=async set=>{await teams.updateOne({_id:t._id},{$set:{...set,updatedAt:new Date()}},{session:s});return{id:String(t._id)}}
  if(command==='team.edit'){const name=text(d.name,50);if(await teams.findOne({event:c.event._id,name,_id:{$ne:t._id}},{session:s}))fail(409,'队名已使用，请更换');const rec=recruitment(d),roles=memberRoles(d,[t.owner,...(t.members||[])]);
   if(t.ddcProjectId && name!==t.name)await reservations.updateOne({_id:t.ddcProjectId,event:t.event,teamId:t._id},{$set:{teamName:name}},{session:s})
   return update({name,description:text(d.description||'',1000,true),...(rec!==undefined?{recruitment:rec}:{}),...(roles!==undefined?{ddcMemberRoles:roles}:{})})}
  if(command==='team.lock'){if(typeof d.locked!=='boolean')fail(400,'请选择锁定状态');const out=await update({complete:d.locked})
   if(d.locked!==!!t.complete)await notify(c.event._id,[t.owner,...(t.members||[])].filter(u=>u!==c.user),d.locked?'team.locked':'team.unlocked',d.locked?`团队「${t.name}」${c.user===t.owner?'已锁定':'已被组织方锁定'}`:`团队「${t.name}」${c.user===t.owner?'已解锁':'已被组织方解锁'}`,d.locked?'锁定期间不能加入新成员，也不能修改团队信息。':'可以继续接受新成员、修改团队信息。',s)
   return out}
  if(command==='team.apply'){
   eligible(c);const source=await mine(c,s)
   if(source&&String(source._id)===String(t._id))fail(409,'你已在这个团队中')
   if(source){if(d.confirmSwitch!==true||d.switchFromTeamId!==String(source._id))fail(409,'请确认通过后退出原团队并加入新团队');await exchange.validate(c.event._id,source,c.user,s)}
   else if(d.switchFromTeamId!==undefined||d.confirmSwitch===true)fail(409,'原团队已变化，请刷新后重新申请')
   if((t.candidates||[]).some(x=>x.userId===c.user))fail(409,'已提交申请')
   if((t.members||[]).length+1>=4)fail(409,'团队已满员（最多 4 人）')
   const message=text(d.message,500);await teams.updateOne({_id:t._id},{$push:{candidates:{userId:c.user,message,roles:[],createdAt:new Date(),...(source?{switchFromTeamId:String(source._id),switchFromTeamName:source.name}:{} )}}},{session:s});const name=await nameOf(c.user,s);await notify(c.event._id,[t.owner],'team.application',`${name} 申请加入团队「${t.name}」`,message,s);return{id:String(t._id)}
  }
  if(command==='team.cancel'){
   eligible(c);const applied=(t.candidates||[]).some(a=>a.userId===c.user);await teams.updateOne({_id:t._id},{$pull:{candidates:{userId:c.user}}},{session:s});if(applied){const name=await nameOf(c.user,s);await notify(c.event._id,[t.owner],'team.applicationCancelled',`${name} 已撤回入队申请`,`团队「${t.name}」的这条入队申请已撤回。`,s)}return{id:String(t._id)}
  }
  if(command==='team.accept'||command==='team.reject'){
   const user=text(d.user,200);if(!(t.candidates||[]).some(x=>x.userId===user))fail(409,'申请已处理或不存在')
   if(command==='team.reject'){await teams.updateOne({_id:t._id},{$pull:{candidates:{userId:user}}},{session:s});await notify(c.event._id,[user],'team.rejected',`加入团队「${t.name}」的申请未通过`,'可以查看其他招募中的团队，或创建自己的队伍。',s);return{id:String(t._id)}}
   await confirmed(c,user,s)
   const source=await teams.findOne({event:c.event._id,$or:[{owner:user},{members:user}]},{session:s}),application=(t.candidates||[]).find(x=>x.userId===user)
   if(application.switchFromTeamId){if(!source||String(source._id)!==application.switchFromTeamId)fail(409,'申请人的原团队已变化，请其重新申请')}
   else if(source)fail(409,'申请人已经加入其他团队')
   if((t.members||[]).length+1>=4)fail(409,'团队已满员（最多 4 人）')
   if(source)await exchange.move(c.event._id,source,user,t,s)
   await teams.updateOne({_id:t._id},{$addToSet:{members:user}},{session:s});await teams.updateMany({event:c.event._id},{$pull:{candidates:{userId:user}}},{session:s});await notify(c.event._id,[user],'team.accepted',`你已加入团队「${t.name}」`,'入队申请已通过，可以查看团队成员、分工和作品。',s);const name=await nameOf(user,s);await notify(c.event._id,[t.owner,...(t.members||[])].filter(u=>u!==c.user),'team.memberJoined',`${name} 已加入团队「${t.name}」`,'团队成员已更新。',s);return{id:String(t._id)}
  }
  if(command==='team.transfer'){
   const user=text(d.user,200);if(!(t.members||[]).includes(user))fail(400,'新队长必须是当前队员');await confirmed(c,user,s)
   const out=await update({owner:user,members:[...(t.members||[]).filter(u=>u!==user),t.owner]})
   {const name=await nameOf(user,s);await notify(c.event._id,[t.owner,...(t.members||[])].filter(u=>u!==c.user),'team.transferred',`${name} 已成为团队「${t.name}」的队长`,`${c.user!==t.owner?'组织方':'原队长'}已将队长移交给 ${name}，今后由其管理团队和提交作品。`,s)}
   return out
  }
  if(command==='team.removeMember'){
   const user=text(d.user,200)
   if(user===t.owner)fail(409,'不能移出队长，请先移交队长或解散团队')
   if(!(t.members||[]).includes(user))fail(404,'该账号不在团队中')
   if(await hardwareHeld(c.event._id,[user],null,s))fail(409,'请先处理该成员预留、借用中的设备和进行中的物料申请','ACTIVE_OBLIGATIONS')
   const out=await update({members:t.members.filter(u=>u!==user)})
   await notify(c.event._id,[user],'team.removed',`你已被移出团队「${t.name}」`,'组织方已将你移出该团队，你可以申请加入其他团队或创建新团队。',s)
   return out
  }
  // Removes the team and any draft project with it; a submitted project keeps the team (checked above).
  if(command==='team.disband'){
   const everyone=[t.owner,...(t.members||[])]
   if(await hardwareHeld(c.event._id,everyone,t._id,s))fail(409,'请先处理该团队预留、借用中的设备和进行中的物料申请','ACTIVE_OBLIGATIONS')
   const drafts=await projects.find({event:c.event._id,team:t._id},{session:s}).project({_id:1}).toArray()
   if(drafts.length){await db.collection('ddc_project_files').updateMany({event:c.event._id,project:{$in:drafts.map(p=>p._id)}},{$set:{active:false}},{session:s});await projects.deleteMany({_id:{$in:drafts.map(p=>p._id)}},{session:s})}
   await retireProjectId(c.event._id,t,'team.disband',drafts[0]?._id,s)
   await teams.deleteOne({_id:t._id},{session:s})
   await notify(c.event._id,everyone,'team.disbanded',`团队「${t.name}」已被解散`,`组织方已解散该团队${drafts.length?'，作品草稿已一并删除':''}。你可以申请加入其他团队或创建新团队。`,s)
   return{id:String(t._id),disbanded:true,projectsRemoved:drafts.length}
  }
  if(command==='team.leave'){
   if(await hardwareHeld(c.event._id,[c.user],t.owner===c.user?t._id:null,s))fail(409,'请先处理预留、借用中的设备和进行中的物料申请','ACTIVE_OBLIGATIONS')
   if(t.owner===c.user){if((t.members||[]).length)fail(409,'队长离队前请先移交队长');if(await projects.findOne({event:c.event._id,team:t._id},{session:s}))fail(409,'已有作品的团队不能解散');await retireProjectId(c.event._id,t,'team.leave',null,s);await teams.deleteOne({_id:t._id},{session:s});return{id:String(t._id)}}
   const out=await update({members:t.members.filter(u=>u!==c.user)});const name=await nameOf(c.user,s);await notify(c.event._id,[t.owner,...(t.members||[])].filter(u=>u!==c.user),'team.memberLeft',`${name} 已退出团队「${t.name}」`,'团队成员和可加入名额已更新。',s);return out
  }
  fail(404,'未知组队操作')
 }}
}
