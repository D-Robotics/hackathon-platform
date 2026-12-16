// DDC-managed events use the transactional workbench. Legacy registration reads
// expose internal model fields; team reads may also mutate membership metadata.
const mongoose=require('mongoose')
const {ddcEventSlug}=require('../../misc/ddc-event')
module.exports=kind=>async(req,res,next)=>{try{
 const segments=req.path.split('/').filter(Boolean).map(v=>decodeURIComponent(v));let event
 const slug=ddcEventSlug()
 if(kind==='registrations'){
  const ids=[...segments,req.body?.registrationId,...(Array.isArray(req.body?.registrationIds)?req.body.registrationIds:[])].filter(v=>typeof v==='string'&&/^[a-f\d]{24}$/i.test(v)).map(v=>new mongoose.mongo.ObjectId(v))
  if(ids.length){const rows=await mongoose.connection.db.collection('registrations').find({_id:{$in:ids}}).project({event:1}).toArray();event=await mongoose.connection.db.collection('events').findOne({_id:{$in:rows.map(r=>r.event)},slug})}
 }
 if(segments.includes(slug))event=await mongoose.connection.db.collection('events').findOne({slug})
 if(!event&&kind==='teams'&&segments[1]?.toLowerCase()==='team'&&/^[a-f\d]{24}$/i.test(segments[2]||'')){const t=await mongoose.connection.db.collection('teams').findOne({_id:new mongoose.mongo.ObjectId(segments[2])});if(t)event=await mongoose.connection.db.collection('events').findOne({_id:t.event})}
 if(event?.slug===slug&&(kind==='registrations'||kind==='teams'||!['GET','HEAD'].includes(req.method)))return res.status(409).json({error:'请使用活动 API 或事务工作台',code:'LEGACY_ENDPOINT_BLOCKED',url:kind==='registrations'?'/api/ddc/events/'+slug+'/application':'/api/event-flow/events/'+slug+'/state'})
 next()
}catch(e){next(e)}}
