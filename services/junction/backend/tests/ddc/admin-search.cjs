// Multi-field and multi-keyword admin search across applications, check-in, players, and teams.
const assert = require('assert/strict')
const mongoose = require('mongoose'), { ObjectId } = mongoose.mongo

;(async () => {
    const uri = process.env.ADMIN_SEARCH_TEST_MONGODB_URI || 'mongodb://127.0.0.1:27181/ddc_test_admin_search?replicaSet=ddcDev'
    if (!uri.includes('/ddc_test_') || !uri.includes('127.0.0.1:27181')) throw Error('Refuse non-dev/test database')
    await mongoose.connect(uri)
    const db = mongoose.connection.db, client = mongoose.connection.client
    try {
        await db.dropDatabase()
        const ddc = require('../../modules/ddc/service')(db, client)
        const flow = require('../../modules/event-flow/service')(db, client)
        await ddc.init()
        await flow.init()

        const e = new ObjectId(), slug = 'admin-search-test'
        await db.collection('events').insertOne({ _id: e, slug, owner: 'owner', organisers: ['org'], published: true })
        await db.collection('userprofiles').insertMany([
            { userId: 'owner', firstName: 'Owner', email: 'owner@example.com' },
            { userId: 'org', firstName: 'Org', email: 'org@example.com' },
            { userId: 'u1', firstName: '示例选手7', email: 'one@example.com' },
            { userId: 'u2', firstName: '示例选手12', email: 'two@example.com' },
            { userId: 'u3', firstName: '示例选手1', email: 'three@example.org' },
        ])
        await db.collection('registrations').insertMany([
            {
                event: e, user: 'u1', status: 'checkedIn', ddcVersion: 1,
                ddcApplication: { name: '示例选手7', phone: '13800001111', email: 'one@example.com', org: '示例大学甲', position: '机器人工程', city: '示例城市', skills: ['ROS2', '视觉算法'], idea: '桌面伴侣机械臂', sentAt: new Date() },
            },
            {
                event: e, user: 'u2', status: 'confirmed', ddcVersion: 1,
                ddcApplication: { name: '示例选手12', phone: '13800002222', email: 'two@example.com', org: '示例大学甲', position: '电子信息', city: '杭州', skills: ['嵌入式', 'PCB'], idea: '秘密激光雷达方案', sentAt: new Date() },
            },
            {
                event: e, user: 'u3', status: 'pending', ddcVersion: 1,
                ddcApplication: { name: '示例选手1', phone: '13800003333', email: 'three@example.org', org: '示例大学乙', position: '计算机科学', city: '北京', skills: ['ROS2', 'VLM'], idea: '自主巡检机器狗', sentAt: new Date() },
            },
        ])
        await db.collection('teams').insertOne({ _id: new ObjectId(), event: e, owner: 'u1', members: ['u2'], name: '智械先锋', description: '桌面机器人', recruitment: '', complete: false, candidates: [], createdAt: new Date(), updatedAt: new Date() })

        // 1. Applications list + counts by university
        const schoolList = await ddc.list(slug, 'org', { q: '示例大学甲' })
        assert.equal(schoolList.applications.length, 2)
        const schoolCounts = await ddc.counts(slug, 'org', { q: '示例大学甲' }, 'applications')
        assert.equal(schoolCounts.total, 2)
        assert.equal(schoolCounts.status.checkedIn, 1)
        assert.equal(schoolCounts.status.confirmed, 1)

        // 2. Multi-keyword AND across fields (university + skill, city + position)
        const schoolRos = await ddc.list(slug, 'org', { q: '示例大学甲 ROS2' })
        assert.deepEqual(schoolRos.applications.map(a => a.details.name), ['示例选手7'])
        const thIdea = await ddc.list(slug, 'org', { q: '清华 巡检' })
        assert.deepEqual(thIdea.applications.map(a => a.details.name), ['示例选手1'])

        // 3. Check-in list + check-in counts by university, without leaking application essays
        const ciList = await ddc.checkInList(slug, 'org', { q: '示例大学甲' })
        assert.equal(ciList.applications.length, 2)
        const ciCounts = await ddc.counts(slug, 'org', { q: '示例大学甲' }, 'checkin')
        assert.equal(ciCounts.total, 2)
        assert.equal(ciCounts.status.checkedIn, 1)
        assert.equal(ciCounts.status.confirmed, 1)
        const ciHangzhou = await ddc.checkInList(slug, 'org', { q: '示例大学甲 杭州' })
        assert.deepEqual(ciHangzhou.applications.map(a => a.details.name), ['示例选手12'])
        const ciNoEssay = await ddc.checkInList(slug, 'org', { q: '秘密激光雷达方案' })
        assert.equal(ciNoEssay.applications.length, 0)

        // 4. Players search by university and email
        const thPlayers = await ddc.players(slug, 'org', { q: '示例大学乙' })
        assert.deepEqual(thPlayers.players.map(p => p.name), ['示例选手1'])

        // 5. Teams search by member university
        const schoolTeams = await flow.list(String(e), 'org', 'teams', { q: '示例大学甲' })
        assert.deepEqual(schoolTeams.items.map(t => t.name), ['智械先锋'])

        console.log('PASS admin search: multi-field and multi-keyword search across applications, counts, check-in, players, and teams')
    } finally {
        await mongoose.disconnect()
    }
})().catch(e => { console.error(e); process.exitCode = 1 })
