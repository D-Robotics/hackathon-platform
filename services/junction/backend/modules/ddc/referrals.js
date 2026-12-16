const crypto=require('crypto')
const {fail}=require('./http')
const {id}=require('../event-flow/common')
// 新链接标识 8 位、避开易混字符（0/O、1/I/L）；旧版 16 位 hex 链接继续可用。
// 两种格式都先归一大小写再匹配：hex 落到小写存储，短码落到大写存储。
const ALPHABET='23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CATEGORIES=['internal_dgp','internal_inviter','external_partner','external_inviter']
const categoryOf=r=>CATEGORIES.includes(r.category)?r.category:'external_partner'
const normalize=code=>{
 if(typeof code!=='string')return null
 const v=code.trim()
 if(/^[A-Fa-f0-9]{16}$/.test(v))return v.toLowerCase()
 if(/^[2-9A-HJKMNP-Za-hjkmnp-z]{8}$/.test(v))return v.toUpperCase()
 return null
}
module.exports=function referralService(db,context){
 const links=db.collection('ddc_referral_links'),regs=db.collection('registrations'),claims=db.collection('ddc_referral_claims')
 const valid=code=>!!normalize(code)
 const generate=()=>{const bytes=crypto.randomBytes(8);let out='';for(let i=0;i<8;i++)out+=ALPHABET[bytes[i]%ALPHABET.length];return out}
 // 以 Mongo 里的已提交历史/归属为准：首次提交（含提交后又撤回的）即锁定，之后认领不再参与。
 const submitted=r=>!!r&&((!!r.status&&r.status!=='incomplete')||!!r.ddcAttribution||(r.ddcHistory||[]).some(h=>h.action==='submitted'))
 // 锁定后的来源视图：pending/claim 只读回已固定的归属（无来源也返回 locked），不读不写 claims。
 async function fixedReferral(c,r,session){
  const partner=r.ddcAttribution&&r.ddcAttribution.partner
  if(!partner)return{referral:null,locked:true}
  const link=await links.findOne({event:c.event._id,code:partner.code},{session})
  return{referral:{code:partner.code,name:link?link.name:partner.name,manual:false,disabled:!link||!!link.disabledAt},locked:true}
 }
 // 名称去重：同一活动内已有同名来源（含已停用）就返回原有来源，不再悄悄生成第二个码；历史重复记录原样保留。
 async function create(c,data,session){
  if(!c.staff)fail(403,'仅活动管理员可以操作')
  const raw=Array.isArray(data.names)?data.names:[data.name]
  if(!Array.isArray(raw)||!raw.length||raw.length>100)fail(400,'请填写 1–100 个合作伙伴名称')
  if(raw.some(v=>typeof v!=='string'))fail(400,'合作伙伴名称无效')
  const names=[...new Set(raw.map(v=>v.trim()).filter(Boolean))]
  if(!names.length||names.some(n=>n.length>100))fail(400,'请填写合作伙伴名称（最多 100 字）')
  const category=data.category===undefined?'external_partner':data.category
  if(!CATEGORIES.includes(category))fail(400,'请选择链接类型')
  const items=[]
  for(const name of names){
   const existing=await links.findOne({event:c.event._id,name},{session})
   if(existing){items.push({code:existing.code,name:existing.name,category:categoryOf(existing),existing:true,disabled:!!existing.disabledAt});continue}
   let code=null
   for(let i=0;i<5&&!code;i++){const candidate=generate();if(!await links.findOne({event:c.event._id,code:candidate},{session}))code=candidate}
   if(!code)fail(500,'邀请链接生成失败，请重试')
   await links.insertOne({event:c.event._id,code,name,category,createdAt:new Date(),createdBy:c.user},{session})
   items.push({code,name,category,existing:false,disabled:false})
  }
  // 顶层 code/name 沿用旧单条 {name} 接口的响应形状，旧客户端不用改；批量结果在 items 里。
  return{code:items[0].code,name:items[0].name,items}
 }
 // 停用只影响之后的绑定与显示，已提交报名上的来源记录不变。
 async function setStatus(c,data,session){
  if(!c.staff)fail(403,'仅活动管理员可以操作')
  const code=normalize(data.code)
  if(!code)fail(400,'邀请链接无效')
  if(typeof data.disabled!=='boolean')fail(400,'状态参数无效')
  const row=await links.findOne({event:c.event._id,code},{session})
  if(!row)fail(404,'邀请链接不存在')
  await links.updateOne({_id:row._id},data.disabled?{$set:{disabledAt:new Date(),disabledBy:c.user}}:{$unset:{disabledAt:'',disabledBy:''}},{session})
  return{ok:true,code,disabled:data.disabled}
 }
 async function setCategory(c,data,session){
  if(!c.staff)fail(403,'仅活动管理员可以操作')
  const code=normalize(data.code)
  if(!code)fail(400,'邀请链接无效')
  if(!CATEGORIES.includes(data.category))fail(400,'请选择链接类型')
  const result=await links.updateOne({event:c.event._id,code},{$set:{category:data.category,updatedAt:new Date(),updatedBy:c.user}},{session})
  if(!result.matchedCount)fail(404,'邀请链接不存在')
  return{ok:true,code,category:data.category}
 }
 // 管理员显式修正已提交报名的来源：保留 conference 等其他归属信息与报名状态，记录新旧来源、操作人和时间。
 async function correct(c,data,session){
  if(!c.staff)fail(403,'仅活动管理员可以操作')
  const r=await regs.findOne({_id:id(data.id),event:c.event._id,ddcApplication:{$exists:true}},{session})
  if(!r)fail(404,'报名不存在')
  if(!Number.isInteger(data.version)||data.version!==(r.ddcVersion||0))fail(409,'报名版本已变化，请刷新','VERSION_CONFLICT')
  const now=new Date()
  let to=null
  if(data.code!==null&&data.code!==undefined){
   const code=normalize(data.code)
   const link=code&&await links.findOne({event:c.event._id,code},{session})
   if(!link)fail(404,'邀请链接无效或已停用','REFERRAL_INVALID')
   if(link.disabledAt)fail(409,'该邀请链接已停用，请先启用','REFERRAL_DISABLED')
   to={code:link.code,name:link.name}
  }
  const from=r.ddcAttribution?.partner||null
  if((from&&from.code)===(to&&to.code))fail(409,'来源未变化')
  const attribution=r.ddcAttribution?{...r.ddcAttribution}:{conference:false,recordedAt:now}
  if(to)attribution.partner=to;else delete attribution.partner
  r.ddcAttribution=attribution;r.ddcVersion=(r.ddcVersion||0)+1;r.updatedAt=now
  r.ddcHistory=[...(r.ddcHistory||[]),{action:'referralCorrected',actor:c.user,at:now,from,to}]
  await regs.replaceOne({_id:r._id},r,{session})
  return{ok:true,version:r.ddcVersion,partner:to}
 }
 // 首次提交时解析归属：本次访问捕获的链接候选（新的在前）优先，其次是登录后认领的候补（换设备恢复）。
 // 停用或无效的候选不绑定，顺延到下一个；旧库里的 manual 认领不再享受优先级，与链接候选同序参与解析。
 // 提交即锁定，认领随即清空，撤回重交或再次访问链接都不会改绑。
 async function resolve(event,user,data,session){
  const claim=await claims.findOne({event,user},{session})
  const conference=typeof data.conferenceUid==='string'&&/^\d{1,32}$/.test(data.conferenceUid)&&user==='community|'+data.conferenceUid
  let partner=null
  const seen=new Set(),ordered=[],add=code=>{if(code&&!seen.has(code)){seen.add(code);ordered.push(code)}}
  for(const raw of Array.isArray(data.referralCandidates)?data.referralCandidates.slice(0,9):[])add(normalize(raw))
  if(claim)add(claim.code)
  for(const code of ordered){const r=await links.findOne({event,code,disabledAt:{$exists:false}},{session});if(r){partner={code:r.code,name:r.name};break}}
  if(claim)await claims.deleteOne({_id:claim._id},{session})
  return{partner,conference,recordedAt:new Date()}
 }
 // 登录后尽快认领本次有效来源，同一账号换设备打开报名表即可恢复；清除时删除认领，旧链接不会悄悄复原。
 // 新的链接认领覆盖未提交的旧认领（含旧版手填认领）；请求里的 manual 字段被忽略，返回固定 manual:false 兼容旧形状。
 // 由 service.run 以 referralClaim 调用：与 draft/submit 同一把 registration 锁和事务，
 // 已首次提交的报名在这里只读回固定来源，不改 claims、不改归属。
 async function claim(c,data,session){
  if(c.staff||c.worker)fail(403,'请切换到选手账号')
  const r=await regs.findOne({event:c.event._id,user:c.user},{session})
  if(submitted(r))return fixedReferral(c,r,session)
  if(data&&data.clear===true){await claims.deleteOne({event:c.event._id,user:c.user},{session});return{referral:null}}
  const code=normalize(data&&data.code)
  if(!code)fail(400,'邀请链接格式不正确')
  const link=await links.findOne({event:c.event._id,code},{session})
  if(!link||link.disabledAt)fail(404,'邀请链接无效或已停用','REFERRAL_INVALID')
  const now=new Date()
  await claims.updateOne({event:c.event._id,user:c.user},{$set:{code,name:link.name,updatedAt:now},$setOnInsert:{event:c.event._id,user:c.user,createdAt:now}},{upsert:true,session})
  return{referral:{code,name:link.name,manual:false}}
 }
 async function pending(slug,user){
  const c=await context(slug,user)
  const r=await regs.findOne({event:c.event._id,user})
  if(submitted(r))return fixedReferral(c,r)
  const row=await claims.findOne({event:c.event._id,user})
  if(!row)return{referral:null}
  const link=await links.findOne({event:c.event._id,code:row.code})
  return{referral:{code:row.code,name:link?link.name:row.name,manual:false,disabled:!link||!!link.disabledAt}}
 }
 async function lookup(slug,user,raw){
  const c=await context(slug,user)
  const code=normalize(raw)
  const link=code&&await links.findOne({event:c.event._id,code})
  if(!link||link.disabledAt)fail(404,'邀请链接无效或已停用','REFERRAL_INVALID')
  return{code:link.code,name:link.name}
 }
 async function list(slug,user){const c=await context(slug,user);if(!c.staff)fail(403,'仅活动管理员可以查看');const [items,groups,conference]=await Promise.all([links.find({event:c.event._id}).sort({createdAt:-1}).toArray(),regs.aggregate([{$match:{event:c.event._id,status:{$ne:'incomplete'},'ddcAttribution.partner.code':{$exists:true}}},{$group:{_id:{code:'$ddcAttribution.partner.code',status:'$status'},count:{$sum:1}}}]).toArray(),regs.aggregate([{$match:{event:c.event._id,status:{$ne:'incomplete'},'ddcAttribution.conference':true}},{$group:{_id:'$status',count:{$sum:1}}}]).toArray()]);return{conferenceSubmitted:conference.reduce((n,x)=>n+x.count,0),items:items.map(r=>{const matches=groups.filter(g=>g._id.code===r.code),sum=xs=>matches.filter(x=>xs.includes(x._id.status)).reduce((a,x)=>a+x.count,0);return{code:r.code,name:r.name,category:categoryOf(r),createdAt:r.createdAt,disabled:!!r.disabledAt,disabledAt:r.disabledAt||null,submitted:matches.reduce((a,x)=>a+x.count,0),admitted:sum(['accepted','confirmed','checkedIn']),confirmed:sum(['confirmed','checkedIn'])}})}}
 return{create,setStatus,setCategory,correct,resolve,claim,pending,lookup,list,normalize,init:()=>Promise.all([links.createIndex({event:1,code:1},{unique:true}),claims.createIndex({event:1,user:1},{unique:true})]),valid}
}
