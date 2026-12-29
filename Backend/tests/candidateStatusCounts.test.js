const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { candidateListTabStatus } = require('../utils/candidateTabStatus');
test('candidate pagination keeps status tab totals across the selected status', async () => {
 let pipeline, handler;
 const router = { get(route, ...handlers) { if (route === '/') handler = handlers.at(-1); }, post() {}, patch() {}, put() {}, delete() {}, use() {} };
 vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../routes/CandidatesByJobroutes.js'), 'utf8'), {
  module: { exports: {} }, console: { log() {}, error() {} }, Date, RegExp,
  require(name) {
   if (name === '../services/recovery') return { handle: fn => fn };
   if (name === 'express') return { Router: () => router };
   if (name === '../models/CandidatesByJob') return { aggregate: async value => { pipeline = value; return [{candidates: [], totalCount: [{count: 2}], statusCounts: [{_id:'New', count:3},{_id:'Joined', count:2}]}]; } };
   if (name.includes('Upload') || name === '../middleware/upload') return { single: () => () => {} };
   if (name === '../config/s3Config') return { getSignedUrl: value => value };
   if (name === '../utils/candidateTabStatus') return require(name);
   if (name === 'fs') return fs;
   if (name === 'path') return path;
   return {};
  }
 });
 const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
 await handler({ query: {page:'1',limit:'10',status:'Internal Rejected',search:'Bittu'} }, res);
 assert.equal(res.body.success, true);
 assert.equal(res.body.statusCounts.all, 5);
 assert.equal(res.body.statusCounts.New, 3);
 assert.equal(res.body.totalCandidates, 2);
 const facet = pipeline.find(stage => stage.$facet).$facet;
 const filter = facet.candidates[0].$match;
 assert.equal(filter.status.test('Rejected'), true);
 assert.equal(filter.rejectedBy.$not.test('Mentor'), false);
 assert.equal(filter.rejectedBy.$not.test('Client'), true);
 assert.equal(facet.totalCount[0].$match, filter);
 assert.equal(facet.statusCounts[0].$group._id, candidateListTabStatus);
 assert.ok(!pipeline.some(stage => stage.$match?.status));
 assert.ok(pipeline.some(stage => stage.$match?.$or));
});
