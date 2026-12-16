const {ObjectId}=require('mongoose').mongo
const crypto=require('crypto')
const fail=require('../ddc/http').fail
const id=v=>{if(typeof v!=='string'||!/^[a-f\d]{24}$/i.test(v))fail(400,'编号格式错误');return new ObjectId(v)}
const text=(v,max,optional=false)=>{if(typeof v!=='string'||v.length>max||(!optional&&!v.trim()))fail(400,'请完整填写有效内容');return v.trim()}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.keys(v).sort().reduce((o,k)=>(o[k]=canonical(v[k]),o),{}):v
const hash=v=>crypto.createHash('sha256').update(typeof v==='string'||Buffer.isBuffer(v)?v:JSON.stringify(canonical(v))).digest('hex')
const json=v=>JSON.parse(JSON.stringify(v))
const staff=c=>{if(!c.staff)fail(403,'仅活动管理员可以操作')}
const eligible=c=>{if(!c.eligible||c.staff||c.judge)fail(403,'请使用已确认参赛的选手账号')}
const member=(t,u)=>t.owner===u||(t.members||[]).includes(u)
const maxima=[30,25,20,15,10]
module.exports={ObjectId,crypto,fail,id,text,hash,json,staff,eligible,member,maxima}
