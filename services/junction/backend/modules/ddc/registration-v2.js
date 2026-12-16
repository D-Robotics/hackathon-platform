const schema = require('../../../shared/registration-form.json')
const consentVersion = require('./consent-version')
const { fail } = require('./http')
const retiredFields = new Set(['city','travel','departureCity','travelCost','specialNeeds'])
const visible = (f, src) => !f.when || f.when.values.includes(src[f.when.key])
function validate(src, complete) {
 const out = {schemaVersion:2}
 for(const f of schema.fields) {
  if(retiredFields.has(f.key)) continue
  const v=src[f.key]
  if(f.type==='consent') {
   if(v!==undefined && typeof v!=='boolean') fail(400,`${f.label}字段类型错误`)
   out[f.key]=v===true
  } else if(f.type==='multi') {
   out[f.key]=v===undefined?[]:v
   if(!Array.isArray(out[f.key]) || out[f.key].length>10 || out[f.key].some(x=>typeof x!=='string'||!x.trim()||x.length>80)) fail(400,'技能格式错误')
  } else if(f.type==='number') {
   if(v===undefined || v===null || v==='') out[f.key]=null
   else { if(!['string','number'].includes(typeof v) || !/^\d+$/.test(String(v)) || !Number.isSafeInteger(Number(v))) fail(400,'请填写非负整数金额'); out[f.key]=Number(v) }
  } else {
   if(v!==undefined && typeof v!=='string') fail(400,`${f.label}字段类型错误`)
   out[f.key]=(v||'').trim()
   if(out[f.key].length>f.max) fail(400,`${f.label}字段过长`)
   // Retired tiers live on in optionLabels beyond options: an untouched 独立完成或主导过机器人项目
   // draft re-saves and submits its recorded value, and old clients keep sending their stored enum.
   if(f.type==='select' && out[f.key] && !f.options.includes(out[f.key]) && f.optionLabels?.[out[f.key]]===undefined) fail(400,`${f.label}选项无效`)
  }
  if(complete && visible(f,src) && f.required && (f.type==='consent' ? !out[f.key] : f.type==='multi' ? !out[f.key].length : !out[f.key])) fail(400,`请填写或确认${f.label}`)
 }
 if(out.guardianPhone && !/^\+?[0-9 ()-]{6,25}$/.test(out.guardianPhone)) fail(400,'请填写有效的监护人联系电话')
 if(out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) fail(400,'请填写有效的联系邮箱')
 if(complete && !/^\+?[0-9 ()-]{6,25}$/.test(out.phone)) fail(400,'请填写有效的联系电话')
 if(out.link) {
  const urls=out.link.match(/(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:)[^\s]+/gi)||[]
  if(!urls.length || urls.some(url=>{try{const u=new URL(url);return !['http:','https:'].includes(u.protocol)||u.username||u.password}catch{return true}})) fail(400,'作品链接须为 HTTP / HTTPS，可每行一个并附说明')
 }
 // Preserve old draft evidence without requiring it in the new conditional questions.
 // rdkExperience is the retired combined question; its answers stay readable in review, details and CSV.
 const legacyLimits={priorWork:2000,onsiteWork:2000,rdkPlan:2000,aiNativePlan:2000,rdkExperience:3000}
 for(const key of Object.keys(legacyLimits)) if(src[key]!==undefined) {if(typeof src[key]!=='string'||src[key].length>legacyLimits[key])fail(400,`${key}格式错误`);out[key]=src[key].trim()}
 // A checked policy is only ever stored against the version the client actually showed —
 // on drafts as on submissions, so an older checked draft can never silently re-consent
 // to a newer policy. Unchecked drafts save freely. The confirmation time is the server's,
 // and new submissions record only the policy confirmation, never a blanket confirmedAt.
 out.privacyConsentVersion = consentVersion(out.privacyConsent, src.privacyConsentVersion)
 if(complete) {
  for(const f of schema.fields) if(!visible(f,src)) delete out[f.key]
  out.consent=true;out.sentAt=new Date().toISOString();out.privacyConsentAt=out.sentAt;out.formSourceVersion='registration-v2'
 }
 return out
}
module.exports={validate, retiredFields}
