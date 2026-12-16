const { ObjectId, fail, id, text, json, eligible, member } = require('./common')
const { page, meta } = require('../ddc/http')
const { displayName } = require('../ddc/display-name')

module.exports = db => {
 const conversations=db.collection('ddc_team_conversations'),peers=db.collection('ddc_team_peer_conversations'),messages=db.collection('ddc_team_messages'),teams=db.collection('teams')
 const participants=row=>row.kind==='members'?[row.memberA,row.memberB]:[row.captain,row.applicant]
 const peerFilter=(event,team,a,b)=>{const [memberA,memberB]=[a,b].sort();return {event,team,memberA,memberB}}
 const init=()=>Promise.all([
  conversations.createIndex({event:1,team:1,applicant:1,captain:1},{unique:true}),
   conversations.createIndex({event:1,applicant:1,updatedAt:-1}),
   conversations.createIndex({event:1,captain:1,updatedAt:-1}),
  messages.createIndex({event:1,conversation:1,seq:1},{unique:true}),
  messages.createIndex({event:1,recipient:1,readAt:1,conversation:1}),
  peers.createIndex({event:1,team:1,memberA:1,memberB:1},{unique:true}),
  peers.createIndex({event:1,memberA:1,updatedAt:-1}),
  peers.createIndex({event:1,memberB:1,updatedAt:-1}),
 ])
 async function owned(c, value, session) {
  eligible(c)
  const key={_id:id(value),event:c.event._id}
  const conversation=await conversations.findOne({...key,$or:[{captain:c.user},{applicant:c.user}]},{session})||await peers.findOne({...key,$or:[{memberA:c.user},{memberB:c.user}]},{session})
  if(!conversation)fail(404,'对话不存在或无权查看')
  return conversation
 }
 async function views(c, rows, session) {
  if(!rows.length)return []
  const event=c.event._id,users=[...new Set(rows.flatMap(participants))]
  const people=await db.collection('userprofiles').find({userId:{$in:users}},{session,projection:{userId:1,firstName:1,lastName:1,ddcDisplayName:1}}).toArray()
  const currentTeams=await teams.find({event,_id:{$in:rows.map(x=>x.team)}},{session,projection:{name:1,owner:1,members:1}}).toArray()
  const unread=await messages.aggregate([{$match:{event,conversation:{$in:rows.map(x=>x._id)},recipient:c.user,readAt:null}},{$group:{_id:'$conversation',count:{$sum:1}}}],{session}).toArray()
  return rows.map(row=>{
   const team=currentTeams.find(x=>String(x._id)===String(row.team)),other=participants(row).find(user=>user!==c.user)
   const reason=!team?'队伍已解散':row.kind==='members'?(participants(row).every(user=>member(team,user))?'':'成员已离队，原对话仅供查看'):team.owner!==row.captain?'队长已变更，请联系现任队长':''
   return {id:String(row._id),kind:row.kind||'captain',teamId:String(row.team),teamName:team?.name||row.teamName,otherUser:{user:other,name:displayName(people.find(x=>x.userId===other),other)},isCaptain:team?.owner===c.user,readOnly:!!reason,readOnlyReason:reason,lastMessage:row.lastMessage||'',updatedAt:row.updatedAt,unread:unread.find(x=>String(x._id)===String(row._id))?.count||0}
  })
 }
 async function list(c, query={}) {
  eligible(c);const p=page(query),filter={event:c.event._id,$or:[{captain:c.user},{applicant:c.user}],lastSeq:{$gt:0}}
  const [[result],unread]=await Promise.all([conversations.aggregate([
   {$match:filter},
   {$unionWith:{coll:peers.collectionName,pipeline:[{$match:{event:c.event._id,$or:[{memberA:c.user},{memberB:c.user}],lastSeq:{$gt:0}}}]}},
   {$sort:{updatedAt:-1,_id:-1}},
   {$facet:{items:[{$skip:p.skip},{$limit:p.limit}],total:[{$count:'count'}]}},
  ]).toArray(),messages.countDocuments({event:c.event._id,recipient:c.user,readAt:null})])
  return json({items:await views(c,result.items),pagination:meta(p,result.total[0]?.count||0),unread})
 }
 async function history(c, conversationId, query={}) {
  const conversation=await owned(c,conversationId),p=page({limit:query.limit===undefined?'50':query.limit}),filter={event:c.event._id,conversation:conversation._id}
  if(query.beforeSeq!==undefined){if(typeof query.beforeSeq!=='string'||!/^\d+$/.test(query.beforeSeq)||!Number.isSafeInteger(Number(query.beforeSeq))||Number(query.beforeSeq)<1)fail(400,'消息页码无效');filter.seq={$lt:Number(query.beforeSeq)}}
  const rows=await messages.find(filter).sort({seq:-1}).limit(p.limit+1).toArray(),hasMore=rows.length>p.limit
  if(hasMore)rows.pop();rows.reverse()
  return json({conversation:(await views(c,[conversation]))[0],messages:rows.map(m=>({id:String(m._id),seq:m.seq,sender:m.sender,body:m.body,createdAt:m.createdAt,isMine:m.sender===c.user,readAt:m.readAt||null})),pagination:{hasMore,nextBeforeSeq:hasMore?rows[0].seq:null}})
 }
 async function run(c, command, data, session, replay) {
  eligible(c);const event=c.event._id,now=new Date()
  if(command==='message.open'){
   if(replay){await owned(c,replay.conversation.id,session);return replay}
   const team=await teams.findOne({_id:id(data.teamId),event},{session})
   if(!team)fail(404,'团队不存在')
   let applicant=c.user
   if(data.memberUser!==undefined){
    if(data.applicantUser!==undefined)fail(400,'请选择一种联系对象')
    const target=text(data.memberUser,200)
    if(target===c.user)fail(400,'不能给自己发送组队消息')
    if(!member(team,c.user)||!member(team,target))fail(404,'队员不存在或已离队')
    const filter=peerFilter(event,team._id,c.user,target)
    let row=await peers.findOne(filter,{session})
    if(!row&&team.owner!==c.user&&team.owner!==target){
     row={_id:new ObjectId(),...filter,kind:'members',teamName:team.name,lastSeq:0,createdAt:now,updatedAt:now}
     await peers.insertOne(row,{session})
    }
    if(row)return {conversation:(await views(c,[row],session))[0]}
    applicant=team.owner===c.user?target:c.user
   }else if(team.owner===c.user){
    if(!data.applicantUser)fail(400,'请选择要联系的队员或入队申请人')
    applicant=text(data.applicantUser,200)
    if(applicant===c.user)fail(400,'不能给自己发送组队消息')
    if(!member(team,applicant)&&!(team.candidates||[]).some(a=>a.userId===applicant))fail(404,'队员或入队申请不存在')
   }else if(data.applicantUser!==undefined&&data.applicantUser!==c.user)fail(404,'无权创建其他选手的对话')
   if(member(team,applicant)){
    const existingPeer=await peers.findOne(peerFilter(event,team._id,applicant,team.owner),{session})
    if(existingPeer)return {conversation:(await views(c,[existingPeer],session))[0]}
   }
   const filter={event,team:team._id,applicant,captain:team.owner}
   let row=await conversations.findOne(filter,{session})
   if(!row){row={_id:new ObjectId(),...filter,teamName:team.name,lastSeq:0,createdAt:now,updatedAt:now};await conversations.insertOne(row,{session})}
   return {conversation:(await views(c,[row],session))[0]}
  }
  const conversation=await owned(c,data.conversationId,session)
  if(replay)return replay
  if(command==='message.read'){
   if(!Number.isSafeInteger(data.throughSeq)||data.throughSeq<1||data.throughSeq>conversation.lastSeq)fail(400,'已读消息范围无效')
   await messages.updateMany({event,conversation:conversation._id,recipient:c.user,seq:{$lte:data.throughSeq},readAt:null},{$set:{readAt:now}},{session})
   await db.collection('ddc_notifications').updateMany({event,user:c.user,type:'team.message',conversationId:String(conversation._id),teamMessageSeq:{$lte:data.throughSeq},read:false},{$set:{read:true,readAt:now}},{session})
   return {ok:true}
  }
  if(command!=='message.send')fail(404,'未知消息操作')
  const view=(await views(c,[conversation],session))[0]
  if(view.readOnly)fail(409,view.readOnlyReason)
  const body=text(data.body,2000),seq=conversation.lastSeq+1,recipient=participants(conversation).find(user=>user!==c.user)
  const message={_id:new ObjectId(),event,conversation:conversation._id,seq,sender:c.user,recipient,body,readAt:null,createdAt:now}
  await messages.insertOne(message,{session})
  await (conversation.kind==='members'?peers:conversations).updateOne({_id:conversation._id,event},{$set:{lastSeq:seq,lastMessage:body.slice(0,120),updatedAt:now}},{session})
  const profile=await db.collection('userprofiles').findOne({userId:c.user},{session,projection:{firstName:1,lastName:1,ddcDisplayName:1}}),senderName=displayName(profile,c.user)
  await db.collection('ddc_notifications').insertOne({event,user:recipient,type:'team.message',title:`${senderName} 发来组队消息`,body:body.slice(0,120),senderName,conversationId:String(conversation._id),teamMessageSeq:seq,read:false,createdAt:now},{session})
  return {id:String(message._id),seq}
 }
 return {init,list,history,run}
}
