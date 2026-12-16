const {displayName: profileName}=require('../ddc/display-name')
const {attachmentLimits}=require('./submission-checklist')
const {ObjectId,fail,id,text,hash,json,member,maxima}=require('./common')
module.exports=function createService(db,client,{verifyGithub=require('./github').verifyGithubRepository,readGithub=require('./readme').readReadme}={}){
 const storage=require('../ddc/storage')(db)
 const events=db.collection('events'),ops=db.collection('ddc_flow_operations'),files=db.collection('ddc_project_files')
 const teamMessages=require('./team-messages')(db)
 const teams=require('./teams')(db),projects=require('./projects')(db),judging=require('./judging')(db)
 async function backfillProjectIds(){
  const teams=db.collection('teams'), reservations=db.collection('ddc_project_id_reservations')
  const missing={ddcProjectId:{$exists:false}}
  for await(const team of teams.find(missing,{projection:{event:1}})){
   const project=await db.collection('projects').findOne({event:team.event,team:team._id},{sort:{createdAt:1,_id:1},projection:{_id:1}})
   await teams.updateOne({_id:team._id,...missing},{$set:{ddcProjectId:project?._id || new ObjectId()}})
  }
  for await(const team of teams.find({ddcProjectId:{$exists:true}},{projection:{event:1,name:1,createdAt:1,ddcProjectId:1}})){
   await reservations.updateOne({_id:team.ddcProjectId,event:team.event,teamId:team._id},
    {$setOnInsert:{teamName:team.name,status:'active',createdAt:team.createdAt || new Date()}},{upsert:true})
  }
 }
 async function init(){await Promise.all([
  db.collection('teams').createIndex({event:1,ddcProjectId:1},{unique:true,partialFilterExpression:{ddcProjectId:{$exists:true}}}),
  db.collection('ddc_project_id_reservations').createIndex({event:1,teamId:1},{unique:true}),
  teamMessages.init(),db.collection('ddc_team_archives').createIndex({event:1,teamId:1},{unique:true}),ops.createIndex({event:1,actor:1,key:1},{unique:true}),db.collection('ddc_judges').createIndex({event:1,user:1},{unique:true}),db.collection('ddc_judging_assignments').createIndex({event:1,round:1,project:1},{unique:true}),db.collection('ddc_scores').createIndex({event:1,round:1,project:1,judge:1},{unique:true}),db.collection('ddc_judging_rounds').createIndex({event:1,round:1},{unique:true}),files.createIndex({event:1,project:1,active:1}),db.collection('teams').createIndex({event:1,'ddcBooth.code':1},{unique:true,partialFilterExpression:{'ddcBooth.code':{$exists:true,$type:'string'}}})]);await backfillProjectIds();for(const a of await db.collection('ddc_judging_assignments').find({round:'prelim',reviewers:{$exists:false}}).toArray())await db.collection('ddc_judging_assignments').updateOne({_id:a._id,reviewers:{$exists:false}},{$set:{reviewers:await judging.tasks.reviewers(a)}})}
 async function context(eventId,user,s){if(typeof user!=='string'||!user)fail(401,'请先登录');const event=await events.findOne({_id:id(eventId)},{session:s});if(!event)fail(404,'活动不存在');const policy=await require('../event-permissions').resolve(db,event,user,s);const judge=await db.collection('ddc_judges').findOne({event:event._id,user},{session:s});if(policy.worker&&!judge)fail(403,'无团队或评审管理权限');const reg=await db.collection('registrations').findOne({event:event._id,user},{session:s});const closed=await db.collection('ddc_judging_rounds').findOne({event:event._id,round:'prelim',status:'closed'},{session:s});return{event,user,submissionClosed:!!closed,staff:event.owner===user||(event.organisers||[]).includes(user),eligible:!!reg&&['confirmed','checkedIn'].includes(reg.status)&&!policy.admin&&!policy.worker&&!judge&&!reg.ddcRoleTransfer?.active,judge}}
 async function transaction(eventId,user,command,data,key,run){if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{12,100}$/.test(key))fail(400,'缺少有效操作编号','IDEMPOTENCY_KEY_REQUIRED');if(!data||typeof data!=='object'||Array.isArray(data))fail(400,'请求内容无效');const fingerprint=hash({command,data}),session=client.startSession();let result
 try{await session.withTransaction(async()=>{const c=await context(eventId,user,session);await events.updateOne({_id:c.event._id},{$inc:{ddcFlowRevision:1}},{session});const old=await ops.findOne({event:c.event._id,actor:user,key},{session});if(old&&old.fingerprint!==fingerprint)fail(409,'操作编号已用于其他内容','IDEMPOTENCY_CONFLICT');result=json(await run(c,session,old?.result));if(!old)await ops.insertOne({event:c.event._id,actor:user,key,command,fingerprint,data,result,createdAt:new Date()},{session})},{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});return result}finally{session.endSession()}}
 async function mutate(eventId,user,command,data,key){const run=command.startsWith('message.')?teamMessages.run:command.startsWith('team.')?teams.run:command.startsWith('project.')?projects.run:command.startsWith('judge.')?judging.run:null;if(!run)fail(404,'未知操作');
  // Check public access before the transaction; revision and authorization are checked again inside it.
  if((command==='project.submit'||command==='project.save')&&typeof key==='string'&&/^[a-zA-Z0-9_-]{12,100}$/.test(key)&&data&&typeof data==='object'&&!Array.isArray(data)){
   const previous=await ops.findOne({event:id(eventId),actor:user,key});
   if(!previous){const c=await context(eventId,user),{p}=await projects.own(c);if(p&&((command==='project.submit'&&p.ddcPublicationStatus!=='published')||(command==='project.save'&&p.ddcPublicationStatus==='published'&&data.source!==p.source))){projects.editable(c,p,data.revision);await verifyGithub(command==='project.submit'?p.source:data.source)}}
  }
  const result=await transaction(eventId,user,command,data,key,(c,s,replay)=>run(c,command,data,s,replay));return result.project?{...result,project:require('../ddc/read-model').project(result.project)}:result}
 async function teamViews(c, rows) {
  const users = [...new Set(rows.flatMap(t => [t.owner, ...(t.members || []), ...(c.staff || t.owner === c.user ? (t.candidates || []).map(a => a.userId) : [])]))]
  const people = await db.collection('userprofiles').find({ userId: { $in: users } }).project({ userId: 1, firstName: 1, lastName: 1, ddcDisplayName: 1 }).toArray()
  const name = u => { const p = people.find(p => p.userId === u); return profileName(p, u) }
  // Member skills and candidate org come from the registration application; the phone only for
  // organisers; email and the full application body never enter team views.
  const regs = users.length ? await db.collection('registrations').find({ event: c.event._id, user: { $in: users } }).project({ user: 1, ddcApplication: 1 }).toArray() : []
  const appOf = u => { const r = regs.find(r => r.user === u); return (r && r.ddcApplication) || {} }
  const skills = u => { const s = appOf(u).skills; return Array.isArray(s) ? s.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) : [] }
  const org = u => typeof appOf(u).org === 'string' ? appOf(u).org : ''
  // Organisers, and only organisers, get each member's application phone to reach them.
  const contact = u => (c.staff ? { phone: typeof appOf(u).phone === 'string' ? appOf(u).phone : '' } : {})
  const locked = await teams.lockedIds(c.event._id, rows.map(t => t._id))
  return rows.map(t => {
   const roles = new Map((t.ddcMemberRoles || []).filter(r => r && typeof r.user === 'string' && typeof r.role === 'string').map(r => [r.user, r.role]))
   const booth = t.ddcBooth && typeof t.ddcBooth.code === 'string' ? { code: t.ddcBooth.code, zone: t.ddcBooth.zone || '' } : null
   const prelimGroups = c.staff && Array.isArray(t.ddcPrelimGroups) && t.ddcPrelimGroups.length === 2 ? [...t.ddcPrelimGroups] : null
   return { _id: t._id, projectId: t.ddcProjectId ? String(t.ddcProjectId) : '', name: t.name, description: t.description || '', complete: !!t.complete, count: 1 + (t.members || []).length, ownerName: name(t.owner), isOwner: t.owner === c.user, isMember: member(t, c.user), applied: (t.candidates || []).some(a => a.userId === c.user), recruitment: typeof t.recruitment === 'string' ? t.recruitment : '', booth, ...(prelimGroups ? { prelimGroups } : {}), permanentLocked: locked.has(String(t._id)) || !!t.ddcLockedAt, ...(c.staff || member(t, c.user) ? { owner: t.owner, members: [t.owner, ...(t.members || [])].map(u => ({ user: u, name: name(u), role: roles.get(u) || '', skills: skills(u), ...contact(u) })) } : {}), ...(c.staff || t.owner === c.user ? { candidates: (t.candidates || []).map(a => ({ user: a.userId, name: name(a.userId), message: a.message || a.motivation || '', ...(a.switchFromTeamId ? { switchFromTeamId: a.switchFromTeamId, switchFromTeamName: a.switchFromTeamName || '' } : {}), skills: skills(a.userId), org: org(a.userId) })) } : {}) }
  })
 }
 const list = require('./lists')(db, context, judging, teamViews, teams)
 async function state(eventId, user, query) {
  const { summaryQuery, flow } = require('../ddc/read-model')
  summaryQuery(query)
  const c = await context(eventId, user), event = c.event._id
  const mine = await db.collection('teams').findOne({ event, $or: [{ owner: user }, { members: user }] })
  const p = mine ? await db.collection('projects').findOne({ event, team: mine._id }, { sort: { createdAt: 1 } }) : null
  const result = { role: c.staff ? 'admin' : c.judge ? 'judge' : 'participant', user, eligible: c.eligible, maxTeamSize: 4, myTeam: mine ? (await teamViews(c, [mine]))[0] : null, project: p, files: p ? await files.find({ event, project: p._id, active: true }).project({ bytes: 0, storageKey: 0 }).toArray() : [], window: { closedForJudging: c.submissionClosed, start: c.event.submissionsStartTime, end: c.event.submissionsEndTime, serverTime: new Date() }, criteria: [{ name: '实机完成与可靠性', max: 30 }, { name: '创意与场景价值', max: 25 }, { name: '技术突破与集成', max: 20 }, { name: 'AI native 开发证据', max: 15 }, { name: '可复现与表达', max: 10 }] }
  // Own team only: the frozen baseline once a submit exists (honestly empty for legacy projects
  // submitted before snapshots did), the live reading while still drafting.
  if (mine) {
   const wasSubmitted = p && (p.ddcPublicationStatus === 'published' || Array.isArray(p.ddcRegistrationBaseline) || (p.ddcHistory || []).some(h => h && h.action === 'submitted'))
   result.registrationBaseline = wasSubmitted ? (Array.isArray(p.ddcRegistrationBaseline) ? json(p.ddcRegistrationBaseline) : []) : json(await projects.roster(event, [mine.owner, ...(mine.members || [])], new Date()))
  }
  result.pendingTeams = (await teamViews(c, await db.collection('teams').find({ event, 'candidates.userId': user }).sort({ createdAt: 1, _id: 1 }).toArray())).map(t => { const out = {}; for (const k of ['_id', 'name', 'description', 'recruitment', 'booth', 'permanentLocked', 'ownerName', 'count']) out[k] = t[k]; return { ...out, applied: true } })
  if (c.staff || c.judge) result.rounds = await db.collection('ddc_judging_rounds').find({ event, round:'prelim' }).toArray()
  if (c.judge) {
   result.judgeGroup = c.judge.group
   const planned = await db.collection('teams').find({ event, ddcPrelimGroups: c.judge.group }).toArray()
   const works = planned.length ? await db.collection('projects').find({ event, team: { $in: planned.map(t => t._id) } }, { projection: { team: 1, name: 1, ddcPublicationStatus: 1 } }).toArray() : []
   result.prelimSchedule = planned.map(t => {
    const proj = works.find(w => String(w.team) === String(t._id))
    const half = t.ddcPrelimGroups?.[0] === c.judge.group ? 1 : 2
    const booth = t.ddcBooth && typeof t.ddcBooth.code === 'string' ? { code: t.ddcBooth.code, zone: t.ddcBooth.zone || '' } : null
    return { teamId: String(t._id), projectId: String(proj?._id || t.ddcProjectId || ''), teamName: t.name, projectName: proj?.name || '', submitted: proj?.ddcPublicationStatus === 'published', booth, groups: t.ddcPrelimGroups, half }
   }).sort((a, b) => a.half - b.half || String(a.booth?.code || 'ZZ').localeCompare(String(b.booth?.code || 'ZZ'), 'en', { numeric: true }))
  }
  // The demo workbench still consumes its legacy aggregate. Formal state is summary-only.
  if (query === undefined) {
   result.teams = await teamViews(c, await db.collection('teams').find({ event }).sort({ createdAt: 1, _id: 1 }).toArray())
   if (c.staff || c.judge) {
    result.assignments = await db.collection('ddc_judging_assignments').find({ event, round:'prelim', ...(c.staff ? {} : { 'reviewers.user': user }) }).toArray()
    const booths = await teams.booths(event, result.assignments.map(a => a.project))
    for (const a of result.assignments) { if (a.round === 'prelim') a.reviewers = await judging.tasks.reviewers(a); a.booth = booths.get(String(a.project)) || null }
    result.scores = await db.collection('ddc_scores').find({ event, round:'prelim', ...(c.staff ? {} : { judge: user }) }).toArray()
   }
   if (c.staff) {
    result.judges = await db.collection('ddc_judges').find({ event }).toArray()
    result.projects = await db.collection('projects').find({ event }).toArray()
    result.projectFiles = await files.find({ event, active: true }).project({ bytes: 0, storageKey: 0 }).toArray()
    result.results = await judging.results(event)
    result.audit = await ops.find({ event }).project({ command: 1, actor: 1, data: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(100).toArray()
   }
  }
  return json(flow(result))
 }
 async function upload(eventId,user,input,file,key){if(!file||!Buffer.isBuffer(file.bytes)||!file.bytes.length)fail(400,'附件不能为空');const name=text(file.name,150);if(/[\/\\\x00-\x1f]/.test(name))fail(400,'文件名无效');const ext=name.split('.').pop().toLowerCase(),b=file.bytes;const isImage=['png','jpg','jpeg','webp'].includes(ext);const maxBytes=(ext==='zip'?attachmentLimits.zipMiB:isImage?attachmentLimits.imageMiB:attachmentLimits.pdfMiB)*1024*1024;if(b.length>maxBytes)fail(400,`${ext==='zip'?'ZIP':isImage?'图片':'PDF'} 不能超过 ${maxBytes/(1024*1024)} MiB`);const valid=ext==='pdf'?b.slice(0,5).toString()==='%PDF-':ext==='png'?b.slice(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):['jpg','jpeg'].includes(ext)?b[0]===255&&b[1]===216&&b[2]===255:ext==='webp'?b.length>=12&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP':ext==='zip'?b.length>=4&&[0x04034b50,0x06054b50].includes(b.readUInt32LE(0)):false;if(!valid)fail(400,'仅支持内容匹配的 PDF、PNG/JPEG/WebP、ZIP 附件');const d={projectId:text(input.projectId,24),revision:Number(input.revision),name,size:b.length,sha256:hash(b)};return transaction(eventId,user,'project.upload',d,key,async(c,s,replay)=>{const{team,p}=await projects.own(c,s);if(!p||String(p._id)!==d.projectId)fail(404,'作品不存在');if(replay)return replay;projects.editable(c,p,d.revision);if(await files.countDocuments({event:c.event._id,project:p._id,active:true},{session:s})>=attachmentLimits.count)fail(409,`每个作品最多 ${attachmentLimits.count} 个有效附件`);const f={_id:new ObjectId(),event:c.event._id,project:p._id,user,name,size:b.length,sha256:d.sha256,...(await storage.put(b)),active:true,createdAt:new Date()};await files.insertOne(f,{session:s});await db.collection('projects').updateOne({_id:p._id},{$inc:{ddcRevision:1},$push:{ddcHistory:{action:'uploaded',actor:user,note:name,at:new Date()}}},{session:s});await projects.syncPrelimAssignment(c,team,await db.collection('projects').findOne({_id:p._id},{session:s}),s);return{id:String(f._id)}})}
 async function download(eventId,user,fileId){const c=await context(eventId,user),f=await files.findOne({_id:id(fileId),event:c.event._id,active:true});if(!f)fail(404,'附件不存在');const p=await db.collection('projects').findOne({_id:f.project,event:c.event._id}),t=p?await db.collection('teams').findOne({_id:p.team,event:c.event._id}):null;let allowed=(c.staff||(t&&member(t,user)));if(!allowed&&c.judge){const a=await db.collection('ddc_judging_assignments').find({event:c.event._id,project:f.project,round:'prelim'}).toArray();for(const x of a)if(await judging.tasks.allowed(x,user)&&x.snapshot.files.some(z=>String(z._id)===String(f._id))&&!x.snapshot.members.includes(user))allowed=true}if(!allowed)fail(404,'附件不存在或无权下载');return{name:f.name,bytes:await storage.read(f)}}
 async function readme(eventId,user,projectId,round){
  if(round!==undefined&&round!=='prelim')fail(400,'评审轮次错误')
  const c=await context(eventId,user),p=await db.collection('projects').findOne({_id:id(projectId),event:c.event._id})
  if(!p)fail(404,'作品不存在或无权查看')
  const t=await db.collection('teams').findOne({_id:p.team,event:c.event._id})
  let allowed=c.staff||(t&&member(t,user)),source=p.source
  if(c.judge&&!c.staff){allowed=false;const assignments=await db.collection('ddc_judging_assignments').find({event:c.event._id,project:p._id,round:'prelim'}).toArray();for(const a of assignments)if(await judging.tasks.allowed(a,user)&&!a.snapshot.members.includes(user)){allowed=true;source=a.snapshot.source;break}}
  if(!allowed)fail(404,'作品不存在或无权查看')
  return readGithub(source)
 }
 async function projectChecklist(eventId,user){return projects.checklist(await context(eventId,user))}
 async function checkGithub(eventId,user,source){await context(eventId,user);await verifyGithub(text(source,1200));return{valid:true,source}}
 const teamConversations=async(eventId,user,query)=>teamMessages.list(await context(eventId,user),query)
 const teamConversationMessages=async(eventId,user,conversationId,query)=>teamMessages.history(await context(eventId,user),conversationId,query)
 const reviewList=require('./review-list')(db,context,judging);return{init,mutate,state,list,upload,download,readme,checkGithub,projectChecklist,reviewList,teamConversations,teamConversationMessages}
}
