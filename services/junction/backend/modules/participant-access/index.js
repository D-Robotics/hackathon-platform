const {ObjectId}=require('mongoose').mongo
const approved=['accepted','confirmed','checkedIn']
async function access(db,eventId,userId){
 const event=await db.collection('events').findOne({_id:new ObjectId(eventId)})
 if(!event){const e=new Error('活动不存在');e.status=404;throw e}
 const policy=await require('../event-permissions').resolve(db,event,userId),admin=policy.admin
 const reg=await db.collection('registrations').findOne({event:event._id,user:userId})
 const judge=await db.collection('ddc_judges').findOne({event:event._id,user:userId})
 return {admin,owner:policy.owner,staff:policy.worker,staffRoles:policy.roles,permissions:{review:policy.review,checkin:policy.checkin,material:policy.material,materialManage:policy.materialManage},judge:!!judge,hasRegistration:!!reg,approved:!!reg&&approved.includes(reg.status)&&!policy.admin&&!policy.worker&&!judge&&!reg.ddcRoleTransfer?.active,status:reg?.status||'unregistered'}
}
async function requireAccess(db,eventId,userId,module){
 const a=await access(db,eventId,userId)
 if(a.admin)return a
 if(a.staff){if((module==='material'&&a.permissions.material)||(module==='flow'&&a.judge))return a;const e=new Error('无此模块权限');e.status=403;throw e}
 if(module==='material'&&(a.judge||!['confirmed','checkedIn'].includes(a.status))){const e=new Error('确认参赛后才能查看硬件实验室。');e.status=403;throw e}
 if(a.approved||(module==='flow'&&a.judge))return a
 const e=new Error('报名审核通过后才能进入参赛模块。你可以浏览公开作品 Gallery，或查看自己的报名状态。');e.status=403;throw e
}
// Personal codes belong to ordinary participants only: approved and confirmed/checkedIn, never
// admin/staff/judge even with a confirmed registration left over.
const personalCodeStatus=['confirmed','checkedIn']
async function requirePersonalCodeAccess(db,eventId,userId){
 const a=await access(db,eventId,userId)
 if(a.approved&&personalCodeStatus.includes(a.status)&&!a.admin&&!a.staff&&!a.judge)return a
 const e=new Error('确认参赛后才可使用个人码');e.status=403;e.apiCode='PERSONAL_CODE_UNAVAILABLE';throw e
}
module.exports={access,requireAccess,requirePersonalCodeAccess}
