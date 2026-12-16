const express=require('express'),mongoose=require('mongoose'),multer=require('multer'),create=require('./service')
const {attachmentLimits}=require('./submission-checklist')
module.exports=function(resolveActor){const router=express.Router({mergeParams:true});let service,ready;const upload=multer({defParamCharset:'utf8',storage:multer.memoryStorage(),limits:{fileSize:attachmentLimits.zipMiB*1024*1024,files:1,fields:2,parts:3,fieldSize:200}}).single('file')
// Origin, JSON and error format are shared with /api/ddc and /api/material (ddc/http.js).
const{fail,guard,errorsFor}=require('../ddc/http')
router.use(guard({multipart:['/files']}))
router.use(async(req,res,next)=>{
 try {
  const actor=await resolveActor(req)
  if(!actor?.userId)fail(401,'请先登录')
  req.flowActor=actor
  const {db,client}=mongoose.connection
  if(!db)fail(503,'数据库连接中')
  await require('../participant-access').requireAccess(db,actor.eventId,actor.userId,'flow')
  if(!service){
   service=create(db,client)
   ready=service.init().catch(e=>{service=null;throw e})
  }
  await ready
  req.flowService=service
  next()
 } catch(e){next(e)}
})
router.use(require('../ddc/http').rateLimit('event-flow-write', 60))
const handle=fn=>async(req,res,next)=>{try{await fn(req,res)}catch(e){next(e)}}
router.get('/team-conversations',handle(async(req,res)=>res.json(await req.flowService.teamConversations(req.flowActor.eventId,req.flowActor.userId,req.query))))
router.get('/team-conversations/:id/messages',handle(async(req,res)=>res.json(await req.flowService.teamConversationMessages(req.flowActor.eventId,req.flowActor.userId,req.params.id,req.query))))
router.get('/judging/tasks',handle(async(req,res)=>res.json(await req.flowService.reviewList(req.flowActor.eventId,req.flowActor.userId,req.query))))
router.get('/project-checklist',handle(async(req,res)=>res.json(await req.flowService.projectChecklist(req.flowActor.eventId,req.flowActor.userId))))
router.get('/state',handle(async(req,res)=>res.json(await req.flowService.state(req.flowActor.eventId,req.flowActor.userId, req.baseUrl.startsWith('/api/') ? req.query : undefined))))
for (const [path, name] of Object.entries({ teams: 'teams', projects: 'projects', 'project-files': 'projectFiles', assignments: 'assignments', scores: 'scores', judges: 'judges', 'results/prelim': 'results.prelim', audit: 'audit', unteamed: 'unteamed' })) router.get('/' + path, handle(async (req, res) => res.json(await req.flowService.list(req.flowActor.eventId, req.flowActor.userId, name, req.query))))
router.post('/actions/:command',handle(async(req,res)=>res.json(await req.flowService.mutate(req.flowActor.eventId,req.flowActor.userId,req.params.command,req.body,req.get('Idempotency-Key')))))
router.post('/files',upload,guard({multipart:['/files']}),handle(async(req,res)=>res.json(await req.flowService.upload(req.flowActor.eventId,req.flowActor.userId,req.body,req.file&&{name:req.file.originalname,bytes:req.file.buffer},req.get('Idempotency-Key')))))
router.post('/github/check',handle(async(req,res)=>res.json(await req.flowService.checkGithub(req.flowActor.eventId,req.flowActor.userId,req.body.source))))
router.get('/projects/:id/readme',require('../ddc/http').rateLimit('flow-readme',60,60000,{includeReads:true}),handle(async(req,res)=>res.json(await req.flowService.readme(req.flowActor.eventId,req.flowActor.userId,req.params.id,req.query.round))))
router.get('/files/:id',handle(async(req,res)=>{const f=await req.flowService.download(req.flowActor.eventId,req.flowActor.userId,req.params.id);require('../ddc/security').attachment(res,f.name);res.set('Content-Type','application/octet-stream');res.send(f.bytes)}))
router.use(errorsFor('event-flow',{statusOf:err=>err instanceof multer.MulterError||/^(?:Multipart: |Unexpected end of (?:form|multipart data)$)/.test(err.message||'')?400:err.code===11000?409:500,messages:{400:`上传内容无效，请重试；单文件不能超过 ${attachmentLimits.zipMiB} MiB`,409:'数据已变化或名称重复，请刷新',500:'流程服务暂不可用，请刷新确认操作结果',503:'数据库连接中'}}));return router}
