const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { validateCandidateContact } = require('../services/candidateContact');

function load() {
  const handlers = {}, changes = [];
  let candidate;
  const job = { assignedRecruiters: ['team','outside'], _id: 'job', status: 'Open' };
  const chain = value => ({ populate() { return this; }, select() { return this; }, sort() { return this; }, lean: async () => value });
  const router = { use() {}, get(route, handler) { handlers["GET " + route] = handler; }, delete() {}, post(route, ...args) { handlers['POST ' + route] = args.at(-1); }, patch(route, ...args) { handlers['PATCH ' + route] = args.at(-1); } };
  const source = {
    aggregate: async pipeline => {
      changes.push(pipeline);
      return [{ _id: 'waiting', count: 3 }, { _id: 'accepted', count: 2 }, { _id: 'messaged', count: 1 }];
    },
    updateOne: async (query, update) => { changes.push({ query, update }); return { modifiedCount: 1 }; },
    exists: async () => false,
    find: query => { assert.ok(query.$or.length); return chain([]); },
    create: async data => { candidate = { ...data, _id: 'candidate' }; return candidate; },
    findById: () => chain(candidate),
    findOne: () => chain(candidate ? { ...candidate, requirementId: job } : null),
    findOneAndUpdate: (_query, update) => { Object.assign(candidate, update.$set); return chain(candidate); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../routes/RecruiterFollowuproutes.js'), 'utf8'), { module: { exports: {} }, console, Date, require(name) {
    if (name === 'express') return { Router: () => router };
    if (name === 'mongoose') return { Types: { ObjectId: class { constructor(id) { this.id = id; } static isValid() { return true; } } } };
    if (name === '../middleware/upload') return { single: () => () => {} };
    if (name === '../models/Users') return { find: query => chain(query._id ? query._id.$in.map(_id => ({ _id })) : [{ _id: 'team' }]) };
    if (name === '../models/Jobs') return { findOne: () => chain(job) };
    if (name === '../models/CandidatesByJob') return { find: () => chain([]) };
    if (name === '../models/FollowUp') return { countDocuments: async () => 0, updateMany: async () => {} };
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
});

test('summary counts only pending LinkedIn steps for the current recruiter', async () => {
  const app = load(), res = response();
  await app.handlers['GET /summary'](request({}), res);
  assert.equal(res.body.summary.pendingLinkedIn, 6);
  assert.equal(res.body.summary.linkedin.accepted, 2);
  const match = app.changes[0][0].$match;
  assert.equal(match.contactSource, 'LinkedIn');
  assert.equal(match.linkedinStage.$ne, 'completed');
  assert.ok(match.recruiterId.$in.every(id => id.id === 'recruiter'));
});
