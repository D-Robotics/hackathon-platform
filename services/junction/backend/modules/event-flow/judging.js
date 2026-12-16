const {fail,id,text,staff,maxima}=require('./common')
module.exports=function judging(db){
 const tasks=require('./review-tasks')(db)
 const roles=db.collection('ddc_judges'),assignments=db.collection('ddc_judging_assignments'),scores=db.collection('ddc_scores'),rounds=db.collection('ddc_judging_rounds')
 const validRound=r=>{if(r!=='prelim')fail(400,'评审轮次错误');return r}
 async function results(event,s){
  const filter={event,round:'prelim'}
  const cards=await assignments.find(filter,{session:s}).toArray()
  const rows=await scores.find({...filter,status:'submitted'},{session:s}).toArray()
  const prelim=[]
  for(const card of cards){
   const project=String(card.project), reviewers=await tasks.reviewers(card,s)
   const totals=[]
   const groups=card.groups.map(group=>{
    const users=reviewers.filter(t=>t.group===group).map(t=>t.user)
    const values=rows.filter(r=>String(r.project)===project&&r.group===group&&users.includes(r.judge))
     .map(r=>r.scores.reduce((sum,value)=>sum+value,0))
    totals.push(...values)
    return {group,count:values.length,required:Math.max(4,users.length),
     mean:values.length?values.reduce((a,b)=>a+b,0)/values.length:null}
   })
   const complete=groups.every(g=>g.count>=g.required)
   const kept=totals.sort((a,b)=>a-b).slice(1,-1)
   const total=complete&&kept.length?Math.round(kept.reduce((a,b)=>a+b,0)/kept.length*100)/100:null
   prelim.push({project,name:card.snapshot.name,groups,complete,total,rank:null})
  }
  prelim.sort((a,b)=>(b.total??-1)-(a.total??-1)||a.name.localeCompare(b.name))
  prelim.forEach((row,i)=>{
   if(row.complete)row.rank=i&&row.total===prelim[i-1].total?prelim[i-1].rank:i+1
  })
  return {prelim}
 }
 async function open(c,r,s){const state=await rounds.findOne({event:c.event._id,round:r},{session:s});if(state?.status==='closed')fail(409,'本轮评分已锁定')}
 async function assign(c,projectId,round,groups,s,reviewers){const p=await db.collection('projects').findOne({_id:id(projectId),event:c.event._id,ddcPublicationStatus:'published'},{session:s});if(!p)fail(404,'请先提交作品');if(p.ddcExcluded)fail(409,'该作品已被管理员移出参评');if(!(p.summary||p.punchline)||!p.technologies?.length||!['priorWork','onsiteWork','rdkPlan','aiNativePlan'].every(k=>p.ddcEvidence?.[k]))fail(409,'作品开发证据不完整，需队长先补齐');const t=await db.collection('teams').findOne({_id:p.team,event:c.event._id},{session:s});if(!t)fail(409,'作品团队不存在');
 const old=await assignments.findOne({event:c.event._id,round,project:p._id},{session:s});if(old){if(await scores.findOne({event:c.event._id,round,project:p._id},{session:s}))fail(409,'已有评分记录，不能修改评审分组');await assignments.updateOne({_id:old._id},{$set:{groups,...(reviewers?{reviewers}:{})}},{session:s});return}
 const files=await db.collection('ddc_project_files').find({event:c.event._id,project:p._id,active:true},{session:s,projection:{_id:1,name:1,size:1,sha256:1}}).toArray();if(!files.length)fail(409,'作品须上传附件后才能进入评审');
 // The snapshot freezes the submitted registration baseline and the booth as of assignment;
 // projects submitted before this existed honestly carry an empty baseline.
 await assignments.insertOne({event:c.event._id,round,project:p._id,groups,...(reviewers?{reviewers}:{}),snapshot:{name:p.name,track:p.track||'',platforms:Array.isArray(p.platforms)?p.platforms:[],summary:p.summary||p.punchline,punchline:p.punchline,description:p.description,technologies:p.technologies,source:p.source,demo:p.demo,video:p.video,evidence:p.ddcEvidence||{},teamName:t.name,members:[t.owner,...(t.members||[])],coverFileId:typeof p.coverFileId==='string'?p.coverFileId:'',files,revision:p.ddcRevision,registrationBaseline:Array.isArray(p.ddcRegistrationBaseline)?p.ddcRegistrationBaseline:[],booth:t.ddcBooth&&typeof t.ddcBooth.code==='string'?{code:t.ddcBooth.code,zone:t.ddcBooth.zone||''}:null},createdAt:new Date()},{session:s});await db.collection('projects').updateOne({_id:p._id},{$set:{ddcJudgingLocked:true}},{session:s})
 }
 async function run(c,cmd,d,s,replay){
  if(cmd==='judge.recuse')fail(409,'本届初审已取消线上回避操作，如需调整评审分配请联系赛务组','RECUSE_DISABLED')
  if(['judge.assignTasks','judge.replace', 'judge.assignRole','judge.removeRole','judge.assignProject','judge.assignProjects','judge.reopen','judge.close','judge.openRound','judge.excludeProject'].includes(cmd))staff(c);else if(cmd!=='judge.score')fail(404,'未知评审操作');else if(!c.judge||c.staff)fail(403,'仅获授权评委可以评分')
  if(replay)return replay
  if(cmd==='judge.assignRole'){
   const user=text(d.user,200),group=text(d.group,1);if(!'ABCDEF'.includes(group))fail(400,'评委组须为 A–F');if(user===c.event.owner||(c.event.organisers||[]).includes(user))fail(403,'管理员不可兼任评分评委');if(!await db.collection('userprofiles').findOne({userId:user},{session:s}))fail(404,'账号不存在');if(await assignments.findOne({event:c.event._id,round:'prelim','reviewers.user':user},{session:s})||await scores.findOne({event:c.event._id,round:'prelim',judge:user},{session:s}))fail(409,'评委已有评分记录，不能调整所属组');await require('../ddc/role-transfer').apply(db,c.event,user,'judge',c.user,d.transfer,s);await roles.updateOne({event:c.event._id,user},{$set:{group}},{upsert:true,session:s});return{user,group}
  }
  // The owner and organisers remove judges, and only judges without any task or score: a judge
  // with tasks stays (replace them per project in 评分详情 instead), even after the prelim is locked.
  if(cmd==='judge.removeRole'){
   const user=text(d.user,200);if(!await roles.findOne({event:c.event._id,user},{session:s}))fail(404,'评委不存在');if(await assignments.findOne({event:c.event._id,round:'prelim','reviewers.user':user},{session:s})||await scores.findOne({event:c.event._id,round:'prelim',judge:user},{session:s}))fail(409,'评委已有评分任务，不能删除；请在评分详情里替换评委');await roles.deleteOne({event:c.event._id,user},{session:s});return{user,removed:true}
  }
  if(cmd==='judge.excludeProject'){
   await open(c,'prelim',s);const project=id(d.projectId),reason=text(d.reason,1000);if(typeof d.excluded!=='boolean')fail(400,'请选择参评状态');if(await assignments.findOne({event:c.event._id,round:'prelim',project},{session:s}))fail(409,'已分配评审的项目不能移出');const changed=await db.collection('projects').updateOne({_id:project,event:c.event._id,ddcPublicationStatus:'published'},{$set:{ddcExcluded:d.excluded,ddcExclusionReason:reason}},{session:s});if(!changed.matchedCount)fail(404,'已提交作品不存在');return{projectId:d.projectId,excluded:d.excluded}
  }
  const round=validRound(d.round)
  if(cmd==='judge.openRound'){if(c.event.ddcResults?.published&&c.event.ddcResults.round===round)fail(409,'请先撤回本轮结果公示','RESULTS_PUBLISHED');text(d.reason,1000);await rounds.updateOne({event:c.event._id,round},{$set:{status:'open'}},{session:s,upsert:true});return{round,status:'open'}}
  await open(c,round,s)
  if(cmd==='judge.close'){
   const rows=(await results(c.event._id,s))[round];
   const submitted=await db.collection('projects').find({event:c.event._id,ddcPublicationStatus:'published',ddcExcluded:{$ne:true}},{session:s}).toArray();if(submitted.some(p=>!rows.some(r=>r.project===String(p._id))))fail(409,'存在尚未分配初评的已提交作品，请分配或注明不参评原因');
   if(!rows.length||rows.some(r=>!r.complete))fail(409,'存在缺分项目，本轮不能锁定');await rounds.updateOne({event:c.event._id,round},{$set:{status:'closed',closedAt:new Date()}},{upsert:true,session:s});return{round,status:'closed'}
  }
  const assignPrelim=async(projectId,groups,users)=>{if(!Array.isArray(groups)||groups.length!==2||new Set(groups).size!==2||groups.some(g=>typeof g!=='string'||! /^[A-F]$/.test(g)))fail(400,'请选择两个不同评委组');for(const group of groups)if(await roles.countDocuments({event:c.event._id,group},{session:s})<4)fail(409,'每组需先授权至少四名评委');const reviewers=await tasks.select(c.event._id,groups,users,s);await assign(c,projectId,'prelim',groups,s,reviewers)}
  if(cmd==='judge.assignProject'){
   await assignPrelim(d.projectId,d.groups,d.reviewers);return{projectId:d.projectId,round}
  }
  // Many projects at once, each with its two groups; one transaction, so all or none are assigned.
  if(cmd==='judge.assignProjects'){
   if(!Array.isArray(d.items)||!d.items.length||d.items.length>200)fail(400,'请选择 1–200 件作品');if(new Set(d.items.map(i=>String(i?.projectId))).size!==d.items.length)fail(400,'作品不能重复');for(const item of d.items){if(await assignments.findOne({event:c.event._id,round:'prelim',project:id(item.projectId)},{session:s}))fail(409,'有作品已经分配过评审，请刷新后重新选择');await assignPrelim(item.projectId,item.groups)}return{count:d.items.length,round}
  }
  const project=id(d.projectId),assignment=await assignments.findOne({event:c.event._id,round,project},{session:s});if(!assignment)fail(404,'项目未分配至本轮评审')
  if(cmd==='judge.replace'){return tasks.replace(c,assignment,d,s)}
  if(cmd==='judge.assignTasks'){if(await scores.findOne({event:c.event._id,round,project},{session:s}))fail(409,'已有评分记录，请使用替补流程');const reviewers=await tasks.select(c.event._id,assignment.groups,d.reviewers,s);await assignments.updateOne({_id:assignment._id},{$set:{reviewers}},{session:s});return{reviewers}}
  const judge=cmd==='judge.reopen'?text(d.user,200):c.user
  const query={event:c.event._id,round,project,judge},old=await scores.findOne(query,{session:s})
  if(cmd==='judge.reopen'){
   if(!await tasks.allowed(assignment,judge,s))fail(409,'评委已被替换，不能重开原任务');
   const reason=text(d.reason,1000);if(old?.status!=='submitted')fail(409,'仅已提交评分可重开');await scores.updateOne(query,{$set:{status:'draft',reopenReason:reason},$inc:{version:1},$push:{history:{action:'reopened',actor:c.user,reason,at:new Date()}}},{session:s});return{status:'draft'}
  }
  if(!await tasks.allowed(assignment,c.user,s))fail(403,'该项目未分配给你');if(assignment.snapshot.members.includes(c.user))fail(403,'不能评审本人团队的作品')
  if(!Number.isInteger(d.version)||d.version!==(old?.version||0))fail(409,'评分版本已变化，请刷新','VERSION_CONFLICT')
  if(old?.status==='recused')fail(409,'历史评分只读，请联系赛务组调整评审分配')
  // A submitted sheet stays editable by its judge while the round is open; the earlier
  // scores are kept in the history so a revision is visible, and the round lock still closes it.
  const now=new Date();let record
  if(cmd==='judge.score'){
   if(!Array.isArray(d.scores)||d.scores.length!==5||d.scores.some((v,i)=>!Number.isInteger(v)||v<0||v>maxima[i]))fail(400,'请按各维度上限填写整数评分');if(typeof d.submit!=='boolean')fail(400,'请选择保存或提交');record={status:d.submit?'submitted':'draft',scores:d.scores,comment:text(d.comment||'',2000,true)}
  }else fail(404,'未知评审操作')
  if(d.submit&&old?.reopenReason)record.reopenReason=null
  const revised=old?.status==='submitted'
  await scores.updateOne(query,{$set:{...record,group:c.judge.group,...(revised?{revisedAt:now}:{}),updatedAt:now,version:d.version+1},$setOnInsert:{...query,createdAt:now},$push:{history:{action:revised?'revised':record.status,actor:c.user,at:now,scores:record.scores,...(revised?{previous:old.scores||[]}:{}),comment:record.comment}}},{upsert:true,session:s});return{status:record.status,version:d.version+1}
 }
 return{run,results,tasks}
}
