const assert=require('assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path')
const {MongoClient,ObjectId}=require('mongoose').mongo
const create=require('../../modules/event-flow/service')
;(async()=>{
 const uri=process.env.FLOW_TEST_MONGODB_URI
 if(!uri?.includes('/ddc_flow_test_'))throw Error('Refuse non-test database')
 const client=await MongoClient.connect(uri,{}),db=client.db()
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'project-fields-'));process.env.DDC_FILE_ROOT=dir
 try{
 await db.dropDatabase()
 const event=new ObjectId(),team=new ObjectId()
 await db.collection('events').insertOne({_id:event,owner:'admin',published:true,submissionsStartTime:new Date(0),submissionsEndTime:new Date(Date.now()+86400000)})
 await db.collection('registrations').insertOne({event,user:'captain',status:'confirmed'})
 await db.collection('teams').insertOne({_id:team,event,owner:'captain',members:[],name:'fields'})
 const api=create(db,client,{verifyGithub:async()=>{}});await api.init();let n=0
 const act=(command,data,user='captain')=>api.mutate(String(event),user,command,data,'fields-alignment-'+(++n))
 let form={name:'作品',track:'端侧 AI',summary:'简'.repeat(200),platforms:['Robotics'],technologies:['开发工具'],video:'https://media.example.org/a/demo', source:'https://github.com/example/rdk_model_zoo',sourcePublic:true,caseConsent:true,priorWork:'基础',onsiteWork:'新增',rdkPlan:'使用',aiNativePlan:'证据'}
 await assert.rejects(()=>act('project.save',{...form,summary:'简'.repeat(201),revision:0}),e=>e.apiCode==='PROJECT_SUMMARY_TOO_LONG')
 let p=(await act('project.save',{...form,revision:0})).project
 assert.equal(p.summary.length,200);assert.equal(p.description,'');assert.equal(p.punchline,'')
 const webp=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')
 const upload=await api.upload(String(event),'captain',{projectId:p._id,revision:p.ddcRevision},{name:'cover.webp',bytes:webp},'fields-upload-cover')
 p=(await api.state(String(event),'captain',{})).project
 p=(await act('project.save',{...form,coverFileId:upload.id,revision:p.ddcRevision})).project
 p=(await act('project.submit',{revision:p.ddcRevision})).project
 assert.equal(p.ddcPublicationStatus,'published');assert.equal(p.description,'')
 assert.equal(await db.collection('ddc_project_files').countDocuments({project:new ObjectId(p._id)}),1,'cover only; no ZIP required')
 await assert.rejects(()=>act('project.save',{...form,video:'',coverFileId:upload.id,revision:p.ddcRevision}),/保留有效的演示/)
 // Historical submissions can still be edited until they acquire a valid video.
 await db.collection('projects').updateOne({_id:new ObjectId(p._id)},{$unset:{video:''}})
 p=(await act('project.save',{...form,video:'',coverFileId:upload.id,revision:p.ddcRevision})).project
 p=(await act('project.save',{...form,coverFileId:upload.id,revision:p.ddcRevision})).project
 // Exact 5 MiB image is accepted, and the larger PDF allowance remains unchanged.
 const boundary=Buffer.alloc(5*1024*1024);boundary.write('RIFF',0);boundary.write('WEBP',8)
 await api.upload(String(event),'captain',{projectId:p._id,revision:p.ddcRevision},{name:'boundary.webp',bytes:boundary},'image-boundary')
 p=(await api.state(String(event),'captain',{})).project
 const largePdf=Buffer.alloc(10*1024*1024);largePdf.write('%PDF-',0)
 await api.upload(String(event),'captain',{projectId:p._id,revision:p.ddcRevision},{name:'review.pdf',bytes:largePdf},'pdf-above-image-limit')
 p=(await api.state(String(event),'captain',{})).project
 // Count the cover and all active attachments. A removed file frees its slot.
 const addFile = (name, bytes) => api.upload(String(event),'captain',{projectId:p._id,revision:p.ddcRevision},
  {name,bytes},'fields-upload-limit-'+(++n))
 const zipBoundary = Buffer.alloc(50*1024*1024)
 zipBoundary.writeUInt32LE(0x04034b50)
 const zip = await addFile('作品.zip', zipBoundary)
 for (let count=4; count<8; count++) {
  p=(await api.state(String(event),'captain',{})).project
  await addFile('照片'+count+'.webp',webp)
 }
 p=(await api.state(String(event),'captain',{})).project
 await assert.rejects(()=>addFile('第九个.webp',webp),/最多 8 个有效附件/)
 await act('project.removeFile',{fileId:zip.id,revision:p.ddcRevision})
 p=(await api.state(String(event),'captain',{})).project
 await addFile('替换.webp',webp)
 p=(await api.state(String(event),'captain',{})).project
 // Empty optional description is also valid on later updates.
 p=(await act('project.save',{...form,description:'',coverFileId:upload.id,revision:p.ddcRevision})).project
 // Legacy text survives when omitted; unchanged over-limit text can be saved but not re-submitted.
 const legacySummary='旧'.repeat(300)
 await db.collection('projects').updateOne({_id:new ObjectId(p._id)},{$set:{summary:legacySummary,punchline:'原一句话',description:'原详细说明',ddcPublicationStatus:'draft'}})
 const legacyForm={...form,summary:legacySummary,coverFileId:upload.id,revision:p.ddcRevision}
 p=(await act('project.save',legacyForm)).project
 assert.equal(p.summary,legacySummary);assert.equal(p.punchline,'原一句话');assert.equal(p.description,'原详细说明')
 await assert.rejects(()=>act('project.submit',{revision:p.ddcRevision}),e=>e.apiCode==='PROJECT_SUMMARY_TOO_LONG')
 p=(await act('project.save',{...form,description:'',coverFileId:upload.id,revision:p.ddcRevision})).project
 p=(await act('project.submit',{revision:p.ddcRevision})).project
 await db.collection('events').updateOne({_id:event},{$set:{submissionsEndTime:new Date(0)}})
 await assert.rejects(()=>act('project.save',{...form,coverFileId:upload.id,revision:p.ddcRevision}), /提交期已结束/)
 await db.collection('events').updateOne({_id:event},{$set:{submissionsEndTime:new Date(Date.now()+86400000)}})
 // The optional description no longer blocks downstream judging.
 for(const group of ['A','B'])for(let i=0;i<4;i++)await db.collection('ddc_judges').insertOne({event,user:group+i,group})
 await act('judge.assignProject',{projectId:p._id,round:'prelim',groups:['A','B']},'admin')
 const assignment=await db.collection('ddc_judging_assignments').findOne({project:new ObjectId(p._id)})
 assert.equal(assignment.snapshot.summary,form.summary);assert.equal(assignment.snapshot.description,'')
 await assert.rejects(()=>act('project.save',{...form,coverFileId:upload.id,revision:p.ddcRevision}), /已进入评审/)
 const oversizedPdf=Buffer.alloc(10*1024*1024+1)
 oversizedPdf.write('%PDF-')
 await assert.rejects(()=>addFile('oversized.pdf',oversizedPdf), /10 MiB/)
 // MIME/size checks fail before persistence, and upload cap agrees with the community.
 const tooLarge=Buffer.alloc(50*1024*1024+1);tooLarge.writeUInt32LE(0x04034b50)
 await assert.rejects(()=>api.upload(String(event),'captain',{}, {name:'large.zip',bytes:tooLarge},'too-large-zip-test'),/50 MiB/)
 const tooLargeImage=Buffer.alloc(5*1024*1024+1)
 await assert.rejects(()=>api.upload(String(event),'captain',{}, {name:'large.webp',bytes:tooLargeImage},'too-large-image-test'),/5 MiB/)
 console.log('PASS: 8 active attachments including cover, ninth rejected, slot reused, exact image/PDF/ZIP limits, editable submission before judging and locked after')
 console.log('PASS: 200/201 boundary, optional description/no ZIP, legacy preservation, WebP and judging snapshot')
 }finally{await db.dropDatabase();await client.close();await fs.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
