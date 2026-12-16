const {displayName: profileName}=require('../ddc/display-name')
const {ObjectId,fail,text,id,eligible,staff}=require('./common')
const types=['具身智能','端侧 AI','智能硬件','创意交互']
const fields={name:100,punchline:220,summary:200,description:12000,track:40,source:1200,demo:1200,video:1200,priorWork:2000,onsiteWork:2000,rdkPlan:2000,aiNativePlan:2000}
const platforms=['Hardware / Embedded','Robotics','Edge AI','Web / Cloud','其他']
const {githubSource:GITHUB_SOURCE, validVideo, materialIssues, editingBlock}=require('./submission-checklist')
function validate(src,previous){const data={};for(const[k,max]of Object.entries(fields)){const value=src[k]??(['punchline','description'].includes(k)?previous?.[k]:'')??'';const unchangedLegacy=k==='summary'&&value===previous?.summary&&value.length<=500;if(k==='summary'&&typeof value==='string'&&value.length>200&&!unchangedLegacy)fail(400,'作品简介不能超过 200 字','PROJECT_SUMMARY_TOO_LONG');data[k]=text(value,unchangedLegacy?500:max,k!=='name')}if(!types.includes(data.track))fail(400,'请选择项目分类');if(src.platforms!==undefined&&(!Array.isArray(src.platforms)||src.platforms.some(v=>!platforms.includes(v))))fail(400,'开发平台选择无效');data.platforms=Array.isArray(src.platforms)?[...new Set(src.platforms)]:[];if(!Array.isArray(src.technologies)||src.technologies.length>15||src.technologies.some(t=>typeof t!=='string'||!t.trim()||t.length>60))fail(400,'技术标签格式错误');data.technologies=[...new Set(src.technologies.map(t=>t.trim()))];data.sourcePublic=true;if(src.caseConsent!==undefined&&typeof src.caseConsent!=='boolean')fail(400,'作品授权确认状态无效');data.caseConsent=src.caseConsent===true;if(src.coverFileId!==undefined&&src.coverFileId&&(typeof src.coverFileId!=='string'||!/^[a-f\d]{24}$/i.test(src.coverFileId)))fail(400,'封面附件编号无效');data.coverFileId=src.coverFileId||'';for(const k of ['source','demo','video'])if(data[k]){let u;try{u=new URL(data[k])}catch(e){fail(400,'链接格式错误')}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)fail(400,'链接只支持 HTTP/HTTPS 且不能包含账号密码')}return data}
module.exports=function projectCommands(db){const projects=db.collection('projects');
 // Registration roster with only the four evidence fields the brief allows; contact and full
 // application stay out. `at` stamps a freeze point, or `new Date()` for a live reading.
 async function roster(event,users,at,s){const uniq=[...new Set(users)];const regs=uniq.length?await db.collection('registrations').find({event,user:{$in:uniq}},{session:s}).toArray():[];const people=uniq.length?await db.collection('userprofiles').find({userId:{$in:uniq}},{session:s}).project({userId:1,firstName:1,lastName:1,ddcDisplayName:1}).toArray():[];const display=u=>{const q=people.find(x=>x.userId===u);return profileName(q,u)};return uniq.sort().map(u=>{const r=regs.find(x=>x.user===u)||{},a=r.ddcApplication||{};return{user:u,name:display(u),registrationId:r._id?String(r._id):null,version:r.ddcVersion||0,capturedAt:at,priorWork:a.priorWork||'',onsiteWork:a.onsiteWork||'',rdkPlan:a.rdkPlan||'',aiNativePlan:a.aiNativePlan||''}})}
 async function own(c,s){eligible(c);const team=await db.collection('teams').findOne({event:c.event._id,$or:[{owner:c.user},{members:c.user}]},{session:s});if(!team)fail(403,'仅本队成员可编辑作品');const p=await projects.findOne({event:c.event._id,team:team._id},{session:s,sort:{createdAt:1}});return{team,p}}
 function editable(c,p,version){const block=editingBlock(c,p);if(block)fail(409,block);if(!Number.isInteger(version)||version!==(p?.ddcRevision||0))fail(409,'作品版本已变化，请刷新','VERSION_CONFLICT')}
 function activeAttachments(event,project,session) {
  return db.collection('ddc_project_files').find({event,project,active:true},{session,projection:{_id:1,name:1}}).toArray()
 }
 async function syncPrelimAssignment(c,team,p,s){
  if(!p||p.ddcPublicationStatus!=='published'||p.ddcExcluded)return
  const files=await db.collection('ddc_project_files').find({event:c.event._id,project:p._id,active:true},{session:s,projection:{_id:1,name:1,size:1,sha256:1}}).toArray()
  if(!files.length)return
  const snapshot={name:p.name,track:p.track||'',platforms:Array.isArray(p.platforms)?p.platforms:[],summary:p.summary||p.punchline,punchline:p.punchline,description:p.description,technologies:p.technologies,source:p.source,demo:p.demo,video:p.video,evidence:p.ddcEvidence||{},teamName:team.name,members:[team.owner,...(team.members||[])],coverFileId:typeof p.coverFileId==='string'?p.coverFileId:'',files,revision:p.ddcRevision,registrationBaseline:Array.isArray(p.ddcRegistrationBaseline)?p.ddcRegistrationBaseline:[],booth:team.ddcBooth&&typeof team.ddcBooth.code==='string'?{code:team.ddcBooth.code,zone:team.ddcBooth.zone||''}:null}
  const assignments=db.collection('ddc_judging_assignments')
  const existing=await assignments.findOne({event:c.event._id,round:'prelim',project:p._id},{session:s})
  if(existing){await assignments.updateOne({_id:existing._id},{$set:{snapshot}},{session:s});return}
  const groups=Array.isArray(team.ddcPrelimGroups)?team.ddcPrelimGroups:null
  if(!groups||groups.length!==2||new Set(groups).size!==2||groups.some(g=>typeof g!=='string'||!/^[A-F]$/.test(g)))return
  const closed=await db.collection('ddc_judging_rounds').findOne({event:c.event._id,round:'prelim',status:'closed'},{session:s})
  if(closed)return
  for(const g of groups)if(await db.collection('ddc_judges').countDocuments({event:c.event._id,group:g},{session:s})<4)return
  const reviewers=await require('./review-tasks')(db).select(c.event._id,groups,undefined,s)
  await assignments.insertOne({event:c.event._id,round:'prelim',project:p._id,groups:[...groups],reviewers,snapshot,autoAssigned:true,createdAt:new Date()},{session:s})
 }
 async function checklist(c) {
  eligible(c)
  const event=c.event._id
  const team=await db.collection('teams').findOne({event,$or:[{owner:c.user},{members:c.user}]},{projection:{owner:1}})
  if(!team)return {stage:'no_team',missing:[]}
  const project=await projects.findOne({event,team:team._id},{sort:{createdAt:1}})
  const captain=team.owner===c.user
  if(project?.ddcPublicationStatus==='published'||(!project?.ddcPublicationStatus&&project?.status==='final'))return {stage:'submitted',missing:[]}
  const editingBlocked=editingBlock(c,project)
  if(!project)return {stage:'no_draft',captain,editingBlocked,missing:[]}
  const attachments=await activeAttachments(event,project._id)
  return {stage:'draft',captain,editingBlocked,missing:materialIssues(project,attachments).map(issue=>issue.label),repositoryVerified:false}
 }
 async function run(c,command,d,s,replay){
  if(command==='project.approveGallery'){
   if(replay)return replay
   staff(c)
   const projectId=id(d.projectId)
   if(typeof d.approved!=='boolean')fail(400,'请选择公开审核操作')
   const p=await projects.findOne({_id:projectId,event:c.event._id},{session:s})
   if(!p)fail(404,'作品不存在')
   if(p.ddcPublicationStatus!=='published')fail(409,'仅已提交的作品可公开发布')
   const now=new Date(),revision=p.ddcRevision||1
   if(d.approved){
    if(!Number.isInteger(d.revision)||d.revision!==(p.ddcRevision||0))fail(409,'作品内容已更新，请刷新核对后再确认公开','VERSION_CONFLICT')
    const snapshot={name:p.name||'',punchline:p.punchline||'',summary:p.summary||'',description:p.description||'',track:p.track||'',platforms:Array.isArray(p.platforms)?[...p.platforms]:[],technologies:Array.isArray(p.technologies)?[...p.technologies]:[],source:p.source||'',demo:p.demo||'',video:p.video||'',coverFileId:p.coverFileId||''}
    await projects.updateOne({_id:p._id},{$set:{ddcGalleryApproved:true,ddcGalleryApprovedRevision:revision,ddcGalleryApprovedAt:now,ddcGalleryApprovedBy:c.user,ddcGallerySnapshot:snapshot},$push:{ddcHistory:{action:'galleryApproved',actor:c.user,revision,at:now}}},{session:s})
    if(!c.event.galleryOpen)await db.collection('events').updateOne({_id:c.event._id,galleryOpen:{$ne:true}},{$set:{galleryOpen:true},$inc:{ddcSettingsVersion:1}},{session:s})
   }else{
    await projects.updateOne({_id:p._id},{$set:{ddcGalleryApproved:false,ddcGalleryApprovedRevision:null,ddcGalleryUnapprovedAt:now,ddcGalleryUnapprovedBy:c.user},$unset:{ddcGallerySnapshot:''},$push:{ddcHistory:{action:'galleryUnapproved',actor:c.user,revision,at:now}}},{session:s})
   }
   return {project:await projects.findOne({_id:p._id},{session:s})}
  }
  const {team,p}=await own(c,s);if(replay)return replay;editable(c,p,d.revision);const now=new Date();
  if(command==='project.save'){
   const data=validate(d,p);if(p?.ddcPublicationStatus==='published'&&(!data.summary||!data.technologies.length||!data.platforms.length||!['priorWork','onsiteWork','rdkPlan','aiNativePlan'].every(k=>data[k])))fail(400,'已提交作品的简介、平台、技术标签与开发证据不能清空')
   // Legacy published projects may fill the newer case fields incrementally. Once a
   // valid source, consent or cover exists, an edit must preserve that requirement.
   const submitted=p?.ddcPublicationStatus==='published'||(!p?.ddcPublicationStatus&&p?.status==='final')
   if(submitted&&validVideo(p.video)&&!validVideo(data.video))fail(400,'已提交作品须保留有效的演示视频链接')
   if(p?.ddcPublicationStatus==='published'){
    if(d.coverFileId===undefined)data.coverFileId=p.coverFileId||''
    if(p.sourcePublic&&GITHUB_SOURCE.test(p.source||'')&&(!data.sourcePublic||!GITHUB_SOURCE.test(data.source)))fail(400,'已提交作品须保留公开的 GitHub 地址')
    if(p.ddcCaseConsent&&!data.caseConsent)fail(400,'已提交作品须保留《团队作品展示与宣传授权协议》同意状态')
    if(p.coverFileId&&!data.coverFileId)fail(400,'已提交作品须保留作品封面')
    if(data.coverFileId){const cover=await db.collection('ddc_project_files').findOne({_id:id(data.coverFileId),event:c.event._id,project:p._id,active:true},{session:s});if(!cover||!/\.(png|jpe?g|webp)$/i.test(cover.name))fail(400,'作品封面须是本作品已上传的 PNG/JPEG/WebP 图片附件')}
   }
   const evidence={priorWork:data.priorWork,onsiteWork:data.onsiteWork,rdkPlan:data.rdkPlan,aiNativePlan:data.aiNativePlan};for(const k of Object.keys(evidence))delete data[k]
   const consentAt=data.caseConsent?(p?.ddcCaseConsentAt||now):(p?.ddcCaseConsentAt||null);delete data.caseConsent
   if(!p){
    let projectId=team.ddcProjectId
    if(!projectId){
     projectId=new ObjectId()
     await db.collection('teams').updateOne({_id:team._id},{$set:{ddcProjectId:projectId}},{session:s})
     await db.collection('ddc_project_id_reservations').updateOne({_id:projectId,event:team.event,teamId:team._id},
      {$setOnInsert:{teamName:team.name,status:'active',createdAt:now}},{upsert:true,session:s})
    }
    const record={_id:projectId,event:c.event._id,team:team._id,...data,ddcEvidence:evidence,ddcCaseConsent:!!d.caseConsent,ddcCaseConsentAt:consentAt,status:'draft',ddcSlot:String(team._id),ddcPublicationStatus:'draft',ddcGalleryApproved:false,ddcRevision:1,ddcHistory:[{action:'saved',actor:c.user,revision:1,at:now}],createdAt:now,updatedAt:now};await projects.insertOne(record,{session:s});return{project:record}}
   await projects.updateOne({_id:p._id},{$set:{...data,ddcEvidence:evidence,ddcCaseConsent:!!d.caseConsent,ddcCaseConsentAt:consentAt,updatedAt:now},$inc:{ddcRevision:1},$push:{ddcHistory:{action:'saved',actor:c.user,revision:(p.ddcRevision||0)+1,at:now}}},{session:s});const saved=await projects.findOne({_id:p._id},{session:s});await syncPrelimAssignment(c,team,saved,s);return{project:saved}
  }
  if(!p)fail(404,'请先保存作品草稿')
  if(command==='project.submit'){
   if(p.ddcPublicationStatus==='published')fail(409,'作品已经提交')
   const attachments=await activeAttachments(c.event._id,p._id,s)
   const [issue]=materialIssues(p,attachments)
   if(issue)fail(400,issue.message,issue.code)
   // Only the FIRST successful submit freezes the roster and locks the team. A resubmit of a
   // project whose submit already went through (frozen baseline or submitted history, whatever
   // its current status) preserves the original baseline and lock timestamp; a legacy project
   // without a snapshot stays without one — its live application is never retrofitted as history.
   const first = !Array.isArray(p.ddcRegistrationBaseline) && !(p.ddcHistory || []).some(h => h && h.action === 'submitted') && !team.ddcLockedAt
   const baseline = first ? await roster(c.event._id, [team.owner, ...(team.members || [])], now, s) : p.ddcRegistrationBaseline
   await projects.updateOne({_id:p._id},{$set:{sourcePublic:true,status:'final',ddcPublicationStatus:'published',ddcGalleryApproved:Boolean(p.ddcGalleryApproved),updatedAt:now,...(first?{ddcRegistrationBaseline:baseline}:{})},$inc:{ddcRevision:1},$push:{ddcHistory:{action:'submitted',actor:c.user,revision:(p.ddcRevision||0)+1,at:now}}},{session:s});await db.collection('teams').updateOne({_id:team._id},{$set:{complete:true,...(team.ddcLockedAt?{}:{ddcLockedAt:now})}},{session:s});const submitted=await projects.findOne({_id:p._id},{session:s});await syncPrelimAssignment(c,team,submitted,s);return{project:submitted}
  }
  if(command==='project.removeFile'){
   const file=await db.collection('ddc_project_files').findOne({_id:id(d.fileId),event:c.event._id,project:p._id,active:true},{session:s});if(!file)fail(404,'附件不存在')
   if(p.ddcGalleryApproved&&p.ddcGallerySnapshot?.coverFileId&&String(p.ddcGallerySnapshot.coverFileId)===String(file._id))fail(409,'该图片正作为已公开版本的封面展示，待新版本审核通过后方可删除')
   if(p.ddcPublicationStatus==='published'&&String(p.coverFileId)===String(file._id))fail(409,'请先选择并保存新的作品封面，再删除当前封面')
   if(p.ddcPublicationStatus==='published'&&await db.collection('ddc_project_files').countDocuments({event:c.event._id,project:p._id,active:true},{session:s})<=1)fail(409,'已提交作品须保留至少一个附件')
   await db.collection('ddc_project_files').updateOne({_id:file._id},{$set:{active:false}},{session:s});await projects.updateOne({_id:p._id},{$inc:{ddcRevision:1}},{session:s});await syncPrelimAssignment(c,team,await projects.findOne({_id:p._id},{session:s}),s);return{id:String(file._id)}
  }
  fail(404,'未知作品操作')
 }
 return{run,own,editable,roster,checklist,syncPrelimAssignment}
}
