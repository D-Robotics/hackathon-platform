const {fail,text}=require('./common')
module.exports=function(db){
 const assignments=db.collection('ddc_judging_assignments'),roles=db.collection('ddc_judges'),scores=db.collection('ddc_scores')
 const reviewers=async(a,s)=>a.reviewers||await roles.find({event:a.event,group:{$in:a.groups}},{session:s}).project({user:1,group:1}).toArray()
 async function allowed(a,user,s){return a.round==='prelim'&&(await reviewers(a,s)).some(r=>r.user===user)}
 async function select(event, groups, users, s) {
   const pool = await roles.find({event, group:{$in:groups}}, {session:s}).toArray()
   let selected
   if (users === undefined) {
     selected = groups.flatMap(g => pool.filter(r => r.group === g).sort((a, b) => a.user.localeCompare(b.user)))
   } else {
     if (!Array.isArray(users) || new Set(users).size !== users.length) fail(400, '评委名单不能重复')
     selected = users.map(user => {
       const role = pool.find(r => r.user === user)
       if (!role) fail(400, '请选择所选组内的评委')
       return role
     })
   }
   if (groups.some(g => selected.filter(r => r.group === g).length < 4)) fail(409, '每个组至少分配四位评委')
   return selected.map(({user, group}) => ({user, group}))
 }
 async function replace(c,a,d,s){const user=text(d.user,200),replacement=text(d.replacement,200),reason=text(d.reason,1000);const list=await reviewers(a,s),old=list.find(r=>r.user===user);if(!old)fail(404,'原评委没有此任务');if(list.some(r=>r.user===replacement))fail(409,'替补已在本项目任务名单');const role=await roles.findOne({event:c.event._id,user:replacement,group:old.group},{session:s});if(!role)fail(409,'替补须为已授权的同组评委');if(a.snapshot.members.includes(replacement))fail(403,'团队成员不能评审本人作品');const prior=await scores.findOne({event:c.event._id,round:'prelim',project:a.project,judge:user},{session:s});if(prior?.reopenReason)fail(409,'已重开的评分须由原评委重新提交');if(prior?.status==='submitted')fail(409,'已提交评分不能直接替换，请先按复核流程处理');if(await scores.findOne({event:c.event._id,round:'prelim',project:a.project,judge:replacement},{session:s}))fail(409,'该替补已有本项目记录，请选择其他评委');await assignments.updateOne({_id:a._id},{$set:{reviewers:list.map(r=>r.user===user?{user:replacement,group:old.group}:r)},$push:{replacementHistory:{user,replacement,reason,actor:c.user,at:new Date()}}},{session:s});return{user,replacement}}
 return{reviewers,allowed,select,replace}
}
