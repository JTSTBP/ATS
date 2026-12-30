const test = require('node:test');
const assert = require('node:assert/strict');
const {profileSource} = require('../utils/profileSource');
const {getLineupForm} = require('../services/lineupConversion');

test('manual profile submissions require an explicit valid source',()=>{
  for(const source of ['Naukri','LinkedIn','Other']) assert.equal(profileSource(null,source),source);
  for(const source of ['Shine',null,undefined,{},'','Unknown']) assert.equal(profileSource(null,source),null);
});
test('conversion preserves captured source over client input and avoids duplicate fields',()=>{
  for(const source of ['Shine','Naukri','LinkedIn','Other']) assert.equal(profileSource(source,'Other'),source);
  const {fields}=getLineupForm({}, {candidateFields:[{name:'Profile Source'},{name:'Source'},{name:'Experience'}]});
  assert.deepEqual(fields.map(f=>f.name).filter(n=>/source|experience/i.test(n)),['Experience']);
});

test('Other can use email or phone without a LinkedIn account',()=>{
  const {validateCandidateContact} = require('../services/candidateContact');
  const body={candidateName:'Sample',contactSource:'Other'};
  assert.ok(validateCandidateContact(body).error);
  assert.equal(validateCandidateContact({...body,email:'sample@example.invalid'}).data.contactSource,'Other');
  assert.equal(validateCandidateContact({...body,phone:'9876543210'}).data.contactSource,'Other');
});
