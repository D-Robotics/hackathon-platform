const assert = require('assert/strict')
const mongoose = require('mongoose')
;(async () => {
    const uri = process.env.GALLERY_GATE_TEST_URI
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_gallerygate_[a-z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Isolated dev database only')
    await mongoose.connect(uri)
    const db = mongoose.connection.db
    try {
        const event = new mongoose.mongo.ObjectId(), slug = 'gallery-gate-test'
        await db.collection('events').insertOne({ _id: event, slug, owner: 'admin', published: true, galleryOpen: false })
        const svc = require('../../modules/ddc/service')(db, mongoose.connection.client); await svc.init()
        let seq = 0
        const visit = (visitor = 'a') => svc.traffic.view(slug, { path: '/gallery', visitorId: visitor.repeat(32), viewId: (++seq).toString(16).padStart(32, '0') })
        await visit()
        assert.equal(await db.collection('ddc_page_views').countDocuments({event, path:'/gallery'}), 0, 'closed gallery does not store a page view even if an old client sends one')
        await db.collection('events').updateOne({_id:event}, {$set:{galleryOpen:true, published:false}})
        await visit()
        assert.equal(await db.collection('ddc_page_views').countDocuments({event, path:'/gallery'}), 0, 'unpublished event cannot count gallery traffic')
        await db.collection('events').updateOne({_id:event}, {$set:{published:true}})
        await visit(); await visit('b')
        let report = await svc.traffic.summary(slug, 'admin'), page = report.pages.find(p=>p.path==='/gallery')
        assert.equal(page.pageViews,2); assert.equal(page.visitors,2)
        await db.collection('events').updateOne({_id:event}, {$set:{galleryOpen:false}})
        await visit('c')
        report = await svc.traffic.summary(slug, 'admin'); page = report.pages.find(p=>p.path==='/gallery')
        assert.equal(page.pageViews,2); assert.equal(page.visitors,2, 'closing stops new traffic and preserves legitimate previous visits')
        await svc.traffic.view(slug, {path:'/',visitorId:'d'.repeat(32),viewId:'f'.repeat(32)})
        report = await svc.traffic.summary(slug,'admin')
        assert.equal(report.pageViews,3); assert.equal(report.visitors,3, 'homepage traffic unaffected')
        assert.equal((await svc.gallery(slug)).projects.length,0)
        console.log('PASS closed/unpublished gallery traffic blocked, reopening counts, reclosure stops new visits, historical/homepage data preserved')
    } finally { await db.dropDatabase(); await mongoose.disconnect() }
})().catch(e=>{console.error(e);process.exit(1)})
