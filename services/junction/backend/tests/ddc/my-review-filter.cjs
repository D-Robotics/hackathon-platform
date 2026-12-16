const assert = require('assert/strict')
const mongoose = require('mongoose'), express = require('express'), { ObjectId } = mongoose.mongo
;(async () => {
    const uri = process.env.DDC_MY_REVIEW_TEST_URI
    if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_api_test_myreview_[a-zA-Z0-9]+\?replicaSet=ddcDev$/.test(uri || '')) throw Error('Refuse non-isolated dev/test database')
    await mongoose.connect(uri)
    const db = mongoose.connection.db, event = new ObjectId(), other = new ObjectId(), slug = 'my-review-test'
    let server
    try {
        const s = require('../../modules/ddc/service')(db, mongoose.connection.client)
        await s.init()
        await db.collection('events').insertMany([{ _id: event, slug, owner: 'admin' }, { _id: other, slug: 'other', owner: 'admin' }])
        await db.collection('userprofiles').insertMany(['admin','reviewer-a','reviewer-b','checkin','player'].map(userId => ({userId,firstName:'同名审核人'})))
        await db.collection('ddc_staff').insertMany(['reviewer-a','reviewer-b','checkin'].map(user=>({event,user,roles:[user==='checkin'?'checkin':'applicationReviewer']})))
        const now = Date.now(), decisions = ['accepted','waitlist','rejected']
        const rows = Array.from({length:30}, (_,i)=>({_id:new ObjectId(),event,user:'player-'+i,status:i===28?'incomplete':'pending',createdAt:new Date(now-i*1000),ddcApplication:{name:'测试'+i,phone:'13800138000'},ddcHistory:[],ddcVersion:1,
            ...(i<23?{ddcReview:{recommendations:[{user:'reviewer-a',name:'同名审核人',...(i?{decision:decisions[i%3]}:{})}]}}:{})}))
        rows[23].ddcReview={recommendations:[{user:'reviewer-b',name:'同名审核人',decision:'accepted'}]}
        rows[24].ddcReview={notes:[{by:'reviewer-a',text:'仅备注不算审核建议'}]}
        rows[25].ddcHistory=[{actor:'reviewer-a',action:'recommendationWithdrawn'}]
        rows[26].ddcReview={recommendations:[],recommendationRounds:[{recommendations:[{user:'reviewer-a',decision:'accepted'}]}]}
        rows[29].ddcRoleTransfer={active:true,previousStatus:'incomplete'}
        await db.collection('registrations').insertMany([...rows,{...rows[0],_id:new ObjectId(),event:other,user:'other-player'}])
        const f={myReview:'reviewed',limit:20}
        let a=await s.list(slug,'reviewer-a',f)
        assert.equal(a.pagination.total,23,'personal filtering must happen before pagination')
        assert.deepEqual(a.applications.map(r=>r.id),rows.slice(0,20).map(r=>String(r._id)))
        a=await s.list(slug,'reviewer-a',{...f,page:2})
        assert.deepEqual(a.applications.map(r=>r.id),rows.slice(20,23).map(r=>String(r._id)))
        const unseen=await s.list(slug,'reviewer-a',{myReview:'unreviewed'})
        assert.deepEqual(unseen.applications.map(r=>r.id),rows.slice(23,28).map(r=>String(r._id)))
        assert.equal((await s.list(slug,'reviewer-b',f)).pagination.total,1,'same display name is not the same reviewer')
        assert.equal((await s.list(slug,'admin',f)).pagination.total,0)
        const totals=await s.counts(slug,'reviewer-a',f)
        assert.equal(totals.total,23);assert.equal(totals.stage.review,23);assert.equal(totals.status.incomplete,0)
        assert.deepEqual(totals.suggestion,{none:0,accepted:8,waitlist:8,rejected:7})
        const notReviewed=await s.counts(slug,'reviewer-a',{myReview:'unreviewed'})
        assert.equal(notReviewed.total,5);assert.equal(notReviewed.status.incomplete,1);assert.equal(notReviewed.suggestion.none,4)
        assert.equal((await s.list(slug,'reviewer-a',{...f,suggestion:'rejected',stage:'review',q:'测试'})).pagination.total,7)
        assert.equal((await s.list(slug,'reviewer-a',{...f,suggestion:'none'})).pagination.total,0)
        const nav=await s.neighbors(slug,'reviewer-a',String(rows[19]._id),f)
        assert.equal(nav.total,23);assert.equal(nav.position,20);assert.deepEqual(nav.next,{id:String(rows[20]._id),page:2})
        const absent=await s.neighbors(slug,'reviewer-a',String(rows[23]._id),f)
        assert.equal(absent.position,null);assert.equal(absent.total,23);assert.equal(absent.next,null)
        const exported=[];for await(const r of await s.exportRows(slug,'reviewer-a',f))exported.push(String(r._id))
        assert.deepEqual(exported,rows.slice(0,23).map(r=>String(r._id)))
        await s.run(slug,'reviewer-a','recommendation',{id:String(rows[27]._id),recommended:true,decision:'waitlist'},'add-my-review')
        assert.equal((await s.list(slug,'reviewer-a',f)).pagination.total,24)
        await s.run(slug,'reviewer-a','recommendation',{id:String(rows[27]._id),recommended:false},'withdraw-my-review')
        assert.equal((await s.list(slug,'reviewer-a',f)).pagination.total,23)
        for(const invalid of ['bad','reviewer-b',{},['reviewed']])await assert.rejects(s.list(slug,'reviewer-a',{myReview:invalid}),e=>e.status===400)
        await assert.rejects(s.counts(slug,'reviewer-a',{myReview:'bad'}),e=>e.status===400)
        await assert.rejects(s.list(slug,'checkin',f),e=>e.status===403)
        const app=express();app.use(express.json());app.use((req,res,next)=>{req.user={sub:req.get('x-test-user')||'reviewer-a'};next()});app.use('/api/ddc/events/:slug',require('../../modules/ddc/routes')())
        server=await new Promise(resolve=>{const h=app.listen(0,'127.0.0.1',()=>resolve(h))})
        const root=`http://127.0.0.1:${server.address().port}/api/ddc/events/${slug}`
        const response=await fetch(root+'/applications?myReview=reviewed&limit=20&page=2')
        assert.equal(response.status,200);assert.equal((await response.json()).applications.length,3)
        assert.equal((await fetch(root+'/applications?myReview=bad')).status,400)
        assert.equal((await fetch(root+'/applications?myReview=reviewed',{headers:{'x-test-user':'player'}})).status,403)
        console.log('PASS personal review filter: identity isolation, before-pagination filtering, counts, suggestions, neighbors, export, withdrawal, history, drafts, HTTP and access control')
    } finally { if(server)await new Promise(resolve=>server.close(resolve));await db.dropDatabase();await mongoose.disconnect() }
})().catch(e=>{console.error(e);process.exitCode=1})
