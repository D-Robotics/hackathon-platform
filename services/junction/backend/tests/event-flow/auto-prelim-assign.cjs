const assert = require('node:assert/strict');
const { MongoClient, ObjectId } = require('mongoose').mongo;

(async () => {
  const uri = process.env.FLOW_TEST_MONGODB_URI;
  if (!/^mongodb:\/\/127\.0\.0\.1:27181\/ddc_flow_test_[a-z0-9_]+\?replicaSet=ddcDev$/.test(uri || '')) {
    throw new Error('Isolated dev test database required');
  }
  const client = await MongoClient.connect(uri);
  const db = client.db();
  try {
    await db.dropDatabase();
    const event = new ObjectId();
    const team = new ObjectId();
    const projId = new ObjectId();
    const coverId = new ObjectId();
    const now = new Date();

    await db.collection('events').insertOne({
      _id: event,
      slug: 'auto-assign-test',
      owner: 'admin',
      published: true,
      galleryOpen: false,
      submissionsStartTime: new Date(Date.now() - 3600000),
      submissionsEndTime: new Date(Date.now() + 3600000),
    });
    await db.collection('userprofiles').insertMany([
      { userId: 'admin', firstName: 'Admin', lastName: '' },
      { userId: 'captain', firstName: 'Captain', lastName: '' },
      ...['D', 'E'].flatMap((g, gi) =>
        Array.from({ length: gi === 0 ? 6 : 7 }, (_, i) => ({ userId: `judge-${g}-${i + 1}`, firstName: `${g}${i + 1}`, lastName: '' })),
      ),
    ]);
    await db.collection('registrations').insertOne({ event, user: 'captain', status: 'checkedIn' });
    await db.collection('ddc_judges').insertMany(
      ['D', 'E'].flatMap((g, gi) =>
        Array.from({ length: gi === 0 ? 6 : 7 }, (_, i) => ({ event, user: `judge-${g}-${i + 1}`, group: g, source: 'community', createdAt: now })),
      ),
    );
    await db.collection('teams').insertOne({
      _id: team,
      event,
      name: '超级番薯',
      owner: 'captain',
      members: [],
      ddcProjectId: projId,
      ddcBooth: { code: '37', zone: 'B区' },
      ddcPrelimGroups: ['D', 'E'],
      createdAt: now,
    });
    await db.collection('projects').insertOne({
      _id: projId,
      event,
      team,
      name: 'Octo v1',
      summary: '端侧双臂灵巧抓取',
      track: '具身智能',
      platforms: ['Robotics'],
      technologies: ['ROS 2'],
      source: 'https://github.com/example/octo',
      video: 'https://www.video.example.com/explore/123456',
      coverFileId: String(coverId),
      ddcCaseConsent: true,
      ddcEvidence: { priorWork: 'a', onsiteWork: 'b', rdkPlan: 'c', aiNativePlan: 'd' },
      status: 'draft',
      ddcPublicationStatus: 'draft',
      ddcRevision: 1,
      createdAt: now,
      updatedAt: now,
    });
    await db.collection('ddc_project_files').insertOne({
      _id: coverId,
      event,
      project: projId,
      active: true,
      name: 'cover.png',
      size: 8,
      sha256: 'abc',
      bytes: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });

    const flow = require('../../modules/event-flow/service')(db, client, { verifyGithub: async () => ({ valid: true }) });
    await flow.mutate(String(event), 'captain', 'project.submit', { revision: 1 }, 'auto-submit-key-001');

    const assignment = await db.collection('ddc_judging_assignments').findOne({ event, round: 'prelim', project: projId });
    assert.ok(assignment, 'Assignment should be auto-created immediately upon project.submit');
    assert.deepEqual(assignment.groups, ['D', 'E']);
    assert.equal(assignment.reviewers.length, 13);
    assert.equal(assignment.snapshot.name, 'Octo v1');
    assert.deepEqual(assignment.snapshot.booth, { code: '37', zone: 'B区' });

    await flow.mutate(
      String(event),
      'judge-D-1', 'judge.score',
      { round: 'prelim', projectId: String(projId), submit: true, scores: [28, 22, 18, 13, 9], version: 0 },
      'judge-score-key-001',
    );
    const score = await db.collection('ddc_scores').findOne({ event, project: projId, judge: 'judge-D-1' });
    assert.equal(score.status, 'submitted');

    // Captain can still revise project before submission deadline, and assignment snapshot stays synced!
    await flow.mutate(
      String(event),
      'captain',
      'project.save',
      {
        revision: 2,
        name: 'Octo v2',
        summary: '端侧双臂灵巧抓取升级版',
        track: '具身智能',
        platforms: ['Robotics'],
        technologies: ['ROS 2'],
        source: 'https://github.com/example/octo',
        video: 'https://www.video.example.com/explore/123456',
        coverFileId: String(coverId),
        caseConsent: true,
        priorWork: 'a',
        onsiteWork: 'b',
        rdkPlan: 'c',
        aiNativePlan: 'd',
      },
      'captain-save-after-submit-001',
    );
    const updatedAssign = await db.collection('ddc_judging_assignments').findOne({ event, round: 'prelim', project: projId });
    assert.equal(updatedAssign.snapshot.name, 'Octo v2');
    assert.equal(updatedAssign.reviewers.length, 13);

    console.log('PASS auto prelim assignment on submit, judge scoring and snapshot sync');
  } finally {
    await db.dropDatabase();
    await client.close();
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
