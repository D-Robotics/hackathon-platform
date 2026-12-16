const crypto = require('crypto')
const mongoose = require('mongoose')
const { errors, input, fail } = require('./http')
const display = require('./display-name')
const profileView = (p, user) => ({ id: user.sub, name: display.displayName(p, user.name || '', ''), email: p?.email || user.email || '' })
const token = req => (req.get('authorization') || '').split(' ')[1] || ''
const fingerprint = req => crypto.createHash('sha256').update(token(req)).digest('hex')
async function revoked(req, res, next) {
    try {
        if (req.user && token(req) && mongoose.connection.db && await mongoose.connection.db.collection('ddc_revoked_tokens').findOne({ _id: fingerprint(req), expiresAt: { $gt: new Date() } })) fail(401, '登录凭证已退出，请重新登录', 'TOKEN_REVOKED')
        if (req.user?.sub) {
            await require('./lifecycle').assertActive(mongoose.connection.db, req.user)
        }
        next()
    } catch (e) { next(e) }
}
function routes() {
    const router = require('express').Router()
    router.use(input)
    router.use(require('../auth-adapter').verifyToken)
    router.use(require('./http').rateLimit('identity-write', 60))
    router.get('/me', async (req, res, next) => { try { const db = mongoose.connection.db, p = await db.collection('userprofiles').findOne({ userId: req.user.sub }); await require('./traffic').recordLogin(db, process.env.DDC_EVENT_SLUG || 'hackathon-demo', req.user.sub, { login: false }); res.json(profileView(p, req.user)) } catch (e) { next(e) } })
    router.post('/me/display-name', async (req, res, next) => { try { const p = await display.save(mongoose.connection.db, req.user.sub, req.body?.name); res.json(profileView(p, req.user)) } catch (e) { next(e) } })
    router.get('/accounts/state', async (req,res,next) => { try {
        const db=mongoose.connection.db,p=await require('./lifecycle').authorize(db,req.user.sub,req.query.user)
        res.json(require('./lifecycle').view(p))
    } catch(e){next(e)} })
    router.post('/accounts/state', async (req,res,next) => { try {
        const db=mongoose.connection.db,lifecycle=require('./lifecycle'),{user,action,reason,version}=req.body||{}
        await lifecycle.authorize(db,req.user.sub,user)
        res.json(await lifecycle.change(db,user,action,req.user.sub,reason,version))
    } catch(e){next(e)} })
    router.post('/logout-all', async (req,res,next) => { try {
        const db=mongoose.connection.db,lifecycle=require('./lifecycle'),p=await db.collection('userprofiles').findOne({userId:req.user.sub})
        await lifecycle.change(db,req.user.sub,'revoke',req.user.sub,'用户退出全部设备',p?.ddcSessionVersion||0)
        res.json({ok:true})
    } catch(e){next(e)} })
    router.post('/logout', async (req, res, next) => { try {
        if (!req.get('authorization') || !Number.isFinite(req.user.exp)) fail(400, '退出登录需要带有效期的 Bearer 凭证')
        await mongoose.connection.db.collection('ddc_revoked_tokens').updateOne({ _id: fingerprint(req) }, { $set: { expiresAt: new Date(req.user.exp * 1000) } }, { upsert: true })
        res.json({ ok: true })
    } catch (e) { next(e) } })
    router.use(errors)
    return router
}
module.exports = { revoked, routes }
