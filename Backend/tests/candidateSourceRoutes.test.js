const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { validateCandidateContact } = require('../services/candidateContact');

function load(duplicate = false) {
  const handlers = {}, changes = [];
  let candidate;
  const job = { assignedRecruiters: ['team','outside'], _id: 'job', status: 'Open' };
  const chain = value => ({ skip() { return this; }, limit() { return this; }, populate() { return this; }, select() { return this; }, sort() { return this; }, lean: async () => value });
  const router = { use() {}, get(route, handler) { handlers["GET " + route] = handler; }, delete() {}, post(route, ...args) { handlers['POST ' + route] = args.at(-1); }, patch(route, ...args) { handlers['PATCH ' + route] = args.at(-1); } };
  const source = {
    aggregate: async pipeline => {
      changes.push(pipeline);
      if (pipeline[0].$match.$and?.some(condition => condition.createdAt)) return [{ _id: 'job', count: 4 }];
      if (pipeline[0].$match.linkedinSentAt) return [{ _id: 'recruiter', sent: 3, accepted: 2 }];
      if (pipeline.some(step => step.$facet)) return [{ rows: [], counts: [] }];
      return [{ _id: 'waiting', count: 3 }, { _id: 'accepted', count: 2 }, { _id: 'messaged', count: 1 }];
    },
    updateOne: async (query, update) => { changes.push({ query, update }); return { modifiedCount: 1, matchedCount: 1 }; },
    exists: async () => duplicate,
    find: query => {
      if (query.linkedinSentAt || query.$and?.[0]?.linkedinSentAt) {
        changes.push(query);
        return chain(Array.from({ length: 21 }, (_, i) => ({ name: String(i) })));
      }
      if (query.linkedinProfile) {
        changes.push(query);
        return chain([{ requirementId: 'job' }, { requirementId: 'hidden' }]);
      }
      assert.ok(query.$or.length); return chain([]); },
    create: async data => { candidate = { ...data, _id: 'candidate' }; return candidate; },
    findById: () => chain(candidate),
    findOne: () => chain(candidate ? { ...candidate, requirementId: job } : null),
    findOneAndUpdate: (_query, update) => { Object.assign(candidate, update.$set); return chain(candidate); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../routes/RecruiterFollowuproutes.js'), 'utf8'), { module: { exports: {} }, console, Date, require(name) {
    if (name === '../services/followUpReport') return require(name);
    if (name === 'express') return { Router: () => router };
    if (name === 'mongoose') return { Types: { ObjectId: class { constructor(id) { this.id = id; } static isValid() { return true; } } } };
    if (name === '../middleware/upload') return { single: () => () => {} };
    if (name === '../models/Users') return { populate: async () => {}, find: query => chain(query._id ? query._id.$in.map(_id => ({ _id })) : [{ _id: 'team' }]) };
    if (name === '../models/Jobs') return { countDocuments: async query => { changes.push({ jobQuery: query }); return 1; }, distinct: async () => ['job'], find: () => chain([job]), findOne: () => chain(job) };
    if (name === '../models/CandidatesByJob') return { find: () => chain([]) };
    if (name === '../models/FollowUp') return { aggregate: async () => [], countDocuments: async () => 0, updateMany: async () => {} };
    if (name === '../models/SourcedCandidate') return source;
    if (name === '../models/Communication') return { updateMany: async (query, update) => changes.push({ query, update }) };
    if (name === '../services/candidateContact') return { validateCandidateContact };
    if (name === '../config/s3Config') return { getSignedUrl: value => value };
    if (name === './logactivity') return () => {};
    return {};
  } });
  return { handlers, changes, candidate: () => candidate };
}
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } });
const request = body => ({ user: { _id: 'recruiter', designation: 'Recruiter' }, params: { requirementId: 'job', candidateId: 'candidate' }, body });

test('LinkedIn-only candidates save without a file or empty duplicate queries, and edits preserve the source', async () => {
  const app = load(), res = response();
  await app.handlers['POST /requirements/:requirementId/candidates'](request({ contactSource: 'LinkedIn', candidateName: 'Candidate', linkedinProfile: 'https://www.linkedin.com/in/candidate' }), res);
  assert.equal(res.code, 201);
  assert.equal(res.body.candidate.contactSource, 'LinkedIn');
  assert.equal(app.candidate().resumeFileUrl, null);
  assert.equal(app.candidate().email, '');
  const edited = response();
  await app.handlers['PATCH /candidates/:candidateId'](request({ candidateName: 'Updated candidate' }), edited);
  assert.equal(edited.code, 200); assert.equal(edited.body.candidate.contactSource, 'LinkedIn');
});

test('Naukri requires a resume when creating and reuses its existing resume when editing', async () => {
  const app = load(); const req = request({ contactSource: 'Naukri', email: 'candidate@example.com', phone: '9876543210' });
  const missing = response(); await app.handlers['POST /requirements/:requirementId/candidates'](req, missing); assert.equal(missing.code, 400);
  req.file = { path: 'test-resume.pdf' }; const created = response();
  await app.handlers['POST /requirements/:requirementId/candidates'](req, created); assert.equal(created.code, 201);
  const edited = response(); await app.handlers['PATCH /candidates/:candidateId'](request({ candidateName: 'Candidate' }), edited);
  assert.equal(edited.code, 200); assert.equal(app.candidate().resumeFileUrl, 'test-resume.pdf');
});

test('removing an optional email stops unsent emails instead of changing their recipient to an empty address', async () => {
  const app = load();
  await app.handlers['POST /requirements/:requirementId/candidates'](request({ contactSource: 'Other', candidateName: 'Candidate', linkedinProfile: 'https://www.linkedin.com/in/candidate', email: 'candidate@example.com' }), response());
  const res = response(); await app.handlers['PATCH /candidates/:candidateId'](request({ email: '' }), res);
  assert.equal(res.code, 200);
  const emailChange = app.changes.find(change => change.query.channel === 'EMAIL');
  assert.equal(emailChange.update.$set.status, 'stopped');
  assert.equal(emailChange.update.$set.stopReason, 'candidate_email_changed');
  assert.equal('recipient' in emailChange.update.$set, false);
});

test('changing only email casing preserves existing email sequences', async () => {
  const app = load();
  await app.handlers['POST /requirements/:requirementId/candidates'](request({ contactSource: 'LinkedIn', candidateName: 'Candidate', linkedinProfile: 'https://www.linkedin.com/in/candidate', email: 'candidate@example.com' }), response());
  const res = response(); await app.handlers['PATCH /candidates/:candidateId'](request({ email: 'CANDIDATE@example.com' }), res);
  assert.equal(res.code, 200); assert.equal(app.changes.length, 0);
});

test('delegated creation enforces team membership and requirement allocation', async () => {
  for (const [designation, recruiterId, expected] of [
    ['Mentor','team',201], ['Manager','team',201], ['Admin','outside',201],
    ['Admin','unassigned',403], ['Manager','outside',403], ['Mentor','outside',403], ['Recruiter','outside',403]
  ]) {
    const app = load(), res = response();
    res.sendStatus = code => res.status(code);
    const req = request({ recruiterId, contactSource: 'LinkedIn', candidateName: 'Candidate', linkedinProfile: 'https://www.linkedin.com/in/candidate' });
    req.user.designation = designation;
    await app.handlers['POST /requirements/:requirementId/candidates'](req, res);
    assert.equal(res.code, expected);
    assert.equal(app.candidate()?.recruiterId, expected === 201 ? recruiterId : undefined);
  }
});

test('LinkedIn updates require the previous stage and record the actor', async () => {
  const app = load();
  for (const stage of ['accepted', 'messaged', 'completed', 'invalid']) {
    const req = request({ stage, requirementId: 'job' }), res = response();
    res.sendStatus = code => res.status(code);
    req.user.designation = 'Admin';
    await app.handlers['PATCH /candidates/:candidateId/linkedin'](req, res);
    assert.equal(res.code, stage === 'invalid' ? 400 : 204);
  }
  assert.equal(app.changes.length, 3);
  assert.ok(app.changes.every(change => change.query.requirementId === 'job'));
  assert.equal(app.changes[0].query.$or[0].linkedinStage, 'waiting');
  assert.equal(app.changes[1].query.linkedinStage, 'accepted');
  assert.equal(app.changes[2].query.linkedinStage, 'messaged');
  assert.equal(app.changes[2].update.$set.linkedinUpdatedBy, 'recruiter');
  assert.ok(app.changes[1].update.$set.linkedinMessagedAt instanceof Date);
  assert.ok(app.changes[2].update.$set.linkedinFinalFollowUpAt instanceof Date);
});

test('summary counts only pending LinkedIn steps for the current recruiter', async () => {
  const app = load(), res = response();
  await app.handlers['GET /summary'](request({}), res);
  assert.equal(res.body.summary.pendingLinkedIn, 6);
  assert.equal(res.body.summary.linkedin.accepted, 2);
  const match = app.changes[0][0].$match;
  assert.equal(match.contactSource, 'LinkedIn');
  assert.equal(match.linkedinStage.$nin.join(','), 'completed,saved');
  assert.ok(match.recruiterId.$in.every(id => id.id === 'recruiter'));
});

test('companion prevents same-job duplicate adds and checks the signed-in actor', async () => {
  const body = { fromCompanion: true, companionActor: 'recruiter', contactSource: 'LinkedIn',
    candidateName: 'Test', linkedinProfile: 'https://www.linkedin.com/in/test/' };
  for (const duplicate of [true, false]) {
    const app = load(duplicate), res = response();
    await app.handlers['POST /requirements/:requirementId/candidates'](request(body), res);
    assert.equal(res.code, duplicate ? 409 : 201);
    if (duplicate) assert.equal(app.candidate(), undefined);
    else assert.ok(app.candidate().linkedinDueAt > new Date());
  }
  const app = load(), res = response();
  res.sendStatus = code => res.status(code);
  await app.handlers['POST /requirements/:requirementId/candidates'](request({ ...body, companionActor: 'other' }), res);
  assert.equal(res.code, 403);
});

test('companion scopes updates to profile and stops reminders on reply or no interest', async () => {
  for (const stage of ['followup', 'replied', 'not_interested']) {
    const app = load(), res = response();
    res.sendStatus = code => res.status(code);
    const req = request({ stage, requirementId: 'job', companionActor: 'recruiter',
      companionProfile: 'https://www.linkedin.com/in/Test' });
    await app.handlers['PATCH /candidates/:candidateId/linkedin'](req, res);
    assert.equal(res.code, 204);
    const { query, update } = app.changes[0];
    assert.ok(query.linkedinProfile.test('https://linkedin.com/in/test/?tracking=1'));
    assert.ok(!query.linkedinProfile.test('https://linkedin.com/in/test-other'));
    assert.equal(query.recruiterId.$in[0].id, 'recruiter');
    if (stage === 'followup') {
      assert.equal(query.linkedinFollowedUpAt, null);
      assert.ok(update.$set.linkedinDueAt > new Date());
    } else {
      assert.equal(update.$set.linkedinOutcome, stage);
      assert.equal(update.$set.linkedinStage, 'completed');
      assert.equal(update.$set.linkedinDueAt, null);
    }
  }
});

test('profile lookup rejects non-person URLs and filters by owner and authorized jobs', async () => {
  const app = load(), handler = app.handlers['GET /linkedin/profile'];
  for (const url of ['https://linkedin.com.evil.org/in/test', 'https://linkedin.com/company/test',
    'https://www.linkedin.com/in/Name-123']) {
    const res = response();
    res.sendStatus = code => res.status(code);
    await handler({ ...request({}), query: { url } }, res, error => { throw error; });
    if (!url.endsWith('Name-123')) assert.equal(res.code, 400);
    else {
      assert.equal(res.body.matches.length, 1);
      assert.equal(res.body.matches[0].requirementId, 'job');
      assert.equal(res.body.actor.id, 'recruiter');
      assert.equal(app.changes[0].recruiterId, 'recruiter');
    }
  }
  const manager = { ...request({}), query: { url: 'https://linkedin.com/in/name' } };
  manager.user.designation = 'Manager';
  await handler(manager, response(), error => { throw error; });
  assert.equal(app.changes[1].recruiterId.$in.join(','), 'team,recruiter');
});

test('dashboard LinkedIn counts open scoped lists for each action', async () => {
  for (const stage of ['waiting', 'accepted', 'messaged', 'invalid']) {
    const app = load(), res = response();
    res.sendStatus = code => res.status(code);
    await app.handlers['GET /linkedin']({ ...request({}), query: { stage } }, res, e => { throw e; });
    if (stage === 'invalid') { assert.equal(res.code, 400); continue; }
    const match = app.changes[0][0].$match;
    assert.equal(match.recruiterId.$in[0].id, 'recruiter');
    assert.equal(match.requirementId.$in[0], 'job');
    if (stage === 'waiting') assert.ok(match.linkedinStage.$in.includes(null));
    else assert.equal(match.linkedinStage, stage);
    assert.equal(res.body.rows.length, 0);
  }
});

test('save only stores optional fields without starting reminders', async () => {
  const app = load(), res = response();
  const body = { contactSource: 'LinkedIn', fromCompanion: true, companionActor: 'recruiter',
    candidateName: 'Example', linkedinProfile: 'https://linkedin.com/in/example',
    designation: 'Designer', currentCompany: 'Demo', location: 'Mumbai', recruiterNotes: ' Call later ', saveOnly: true };
  await app.handlers['POST /requirements/:requirementId/candidates'](request(body), res);
  assert.equal(res.code, 201);
  const row = app.candidate();
  assert.equal(row.linkedinStage, 'saved');
  assert.equal(row.linkedinSentAt, undefined);
  assert.equal(row.linkedinDueAt, undefined);
  assert.equal(row.recruiterNotes, 'Call later');
  assert.equal(row.currentCompany, 'Demo');
  assert.equal(row.location, 'Mumbai');
  assert.equal(row.designation, 'Designer');
});

test('sent, accepted, notes and snooze are scoped and update independent fields', async () => {
  for (const stage of ['sent', 'accepted', 'notes', 'snooze', 'resume']) {
    const app = load(), res = response();
    res.sendStatus = code => res.status(code);
    await app.handlers['PATCH /candidates/:candidateId/linkedin'](request({ stage, days: 3,
      requirementId: 'job', originalNotes: 'Before', recruiterNotes: 'After' }), res);
    assert.equal(res.code, 204);
    const { query, update: { $set } } = app.changes[0];
    assert.equal(query.requirementId, 'job');
    assert.equal(query.recruiterId.$in[0].id, 'recruiter');
    if (stage === 'sent') {
      assert.equal(query.linkedinStage, 'saved');
      assert.equal($set.linkedinStage, 'waiting');
      assert.ok($set.linkedinSentAt);
    }
    if (stage === 'accepted') assert.ok($set.linkedinAcceptedAt);
    if (stage === 'notes') {
      assert.equal(query.recruiterNotes, 'Before');
      assert.equal($set.recruiterNotes, 'After');
      assert.equal($set.linkedinStage, undefined);
    }
    if (stage === 'snooze') assert.ok($set.linkedinSnoozedUntil > new Date());
    if (stage === 'resume') assert.equal($set.linkedinSnoozedUntil, null);
  }
});

test('acceptance report only counts verified sends within recruiter scope', async () => {
  const app = load(), res = response();
  await app.handlers['GET /linkedin/acceptance'](request({}), res, error => { throw error; });
  assert.equal(res.body[0].rate, 66.7);
  const match = app.changes[0][0].$match;
  assert.equal(match.linkedinSentAt.$type, 'date');
  assert.equal(match.recruiterId.$in[0].id, 'recruiter');
});

const shineUpload = () => ({
  ...request({ companionSource: 'Shine', contactSource: 'Shine', companionActor: 'recruiter',
    candidateName: 'Synthetic Candidate', email: 'demo@example.org', phone: '9000000000',
    designation: 'Designer', currentCompany: 'Example', experience: '5 years', currentSalary: '5 LPA',
    expectedSalary: '6 LPA', preferredLocation: 'Mumbai', location: 'Chennai', noticePeriod: '30 days',
    skills: 'Design, CAD, Design', education: 'B.Tech', recruiterNotes: 'Test notes' }),
  file: { path: 'demo.pdf' }
});

test('Shine companion saves reviewed fields and resume without creating LinkedIn activity', async () => {
  const app = load(), res = response(), req = shineUpload();
  await app.handlers['POST /requirements/:requirementId/candidates'](req, res);
  assert.equal(res.code, 201);
  const saved = app.candidate();
  for (const key of ['contactSource', 'designation', 'location', 'preferredLocation', 'currentCompany',
    'education', 'experience', 'noticePeriod', 'currentSalary', 'expectedSalary', 'recruiterNotes'])
    assert.equal(saved[key], req.body[key]);
  assert.equal(saved.skills.join(','), 'Design,CAD');
  assert.equal(saved.resumeFileUrl, 'demo.pdf');
  assert.equal(saved.linkedinDueAt, undefined);
  assert.equal(saved.linkedinSentAt, undefined);
  assert.equal(res.body.candidate.currentSalary, '5 LPA');
});

test('Shine blocks invalid contacts, unassigned ownership and missing resumes', async () => {
  for (const [field, value, expected] of [['email', '', 400], ['phone', '', 400], ['file', null, 400],
    ['companionActor', 'wrong', 403], ['recruiterId', 'outside', 403], ['skills', {}, 400]]) {
    const app = load(), res = response(), req = shineUpload();
    res.sendStatus = code => res.status(code);
    if (field === 'file') req.file = value;
    else req.body[field] = value;
    await app.handlers['POST /requirements/:requirementId/candidates'](req, res);
    assert.equal(res.code, expected);
    assert.equal(app.candidate(), undefined);
  }
});

test('Shine rechecks same-requirement duplicates on upload', async () => {
  const app = load(true);
  for (const endpoint of ['shine-check','candidates']) {
    const res = response();
    await app.handlers['POST /requirements/:requirementId/' + endpoint](shineUpload(),res);
    assert.equal(res.code, 409);
    assert.equal(app.candidate(), undefined);
  }
});

test('sourcing dates scope candidate counts before pagination or filter jobs directly', async () => {
  const app = load();
  const list = async query => {
    const res = response();
    await app.handlers['GET /requirements']({ ...request({}), query }, res);
    return res;
  };
  const range = { from: '2026-11-01', to: '2026-11-01' };
  const result = await list(range);
  assert.equal(result.body.requirements[0].candidateCount, 4);
  const [scope, dates] = app.changes[0][0].$match.$and;
  assert.equal(scope.recruiterId, 'recruiter');
  assert.equal(dates.createdAt.$gte.toISOString(), '2026-10-31T18:30:00.000Z');
  assert.equal(dates.createdAt.$lt.toISOString(), '2026-11-01T18:30:00.000Z');
  assert.equal(app.changes[1].jobQuery.$and[1]._id.$in[0], 'job');
  await list({ dateBy: 'requirement', from: range.from });
  assert.equal(app.changes[2].jobQuery.createdAt.$gte.getTime(), dates.createdAt.$gte.getTime());
  assert.equal((await list({ ...range, to: '2026-10-31' })).code, 400);
});

test('request lists intersect recruiter access with the selected owner and status', async () => {
  for (const metric of ['sent', 'accepted', 'pending']) {
    const app = load(), res = response();
    const query = { owner: 'outside', metric };
    await app.handlers['GET /linkedin/acceptance/candidates']({ ...request({}), query }, res, error => { throw error; });
    const [scope, selected] = app.changes[0].$and;
    assert.equal(scope.recruiterId.$in[0].id, 'recruiter');
    assert.equal(scope.linkedinSentAt.$type, 'date');
    assert.equal(selected.recruiterId, query.owner);
    if (metric === 'accepted') assert.equal(selected.linkedinAcceptedAt.$ne, null);
    else assert.equal(selected.linkedinAcceptedAt, metric === 'pending' ? null : undefined);
    assert.equal(res.body.rows.length, 20);
    assert.equal(res.body.hasMore, true);
  }
});

test('all-recruiter drilldowns retain access controls and use the report message conditions', async () => {
  const app = load(), next = error => { throw error; };
  await app.handlers['GET /linkedin/acceptance'](request({}), response(), next);
  const group = app.changes[0][1].$group;
  for (const metric of ['sent', 'messaged', 'followups']) {
    const query = { owner: 'all', metric };
    await app.handlers['GET /linkedin/acceptance/candidates']({ ...request({}), query }, response(), next);
    const match = app.changes.at(-1);
    const [scope, filter] = match.$and || [match];
    assert.equal(scope.recruiterId.$in[0].id, 'recruiter');
    assert.equal(scope.linkedinSentAt.$type, 'date');
    if (metric === 'messaged') assert.deepEqual(filter.$expr, group.messaged.$sum.$cond[0]);
    if (metric === 'followups') {
      assert.deepEqual(filter.$expr.$or[0], group.firstFollowUps.$sum.$cond[0]);
      assert.deepEqual(filter.$expr.$or[1], group.finalFollowUps.$sum.$cond[0]);
    }
  }
});
