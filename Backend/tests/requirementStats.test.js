const test = require('node:test');
const assert = require('node:assert/strict');
const summary = require('../utils/requirementStats');
test('summary uses the entire filtered open cohort and caps hires per job', async () => {
  const filters = {$and:[{CreatedBy:'manager'},{assignedRecruiters:'owner'},{title:/engineer/i}]};
  const Job = {find(q){
    assert.deepEqual(q, {$and:[filters,{status:'Open'}]});
    return { select:()=>({lean:async()=>[
      {_id:'a',clientId:'one',noOfPositions:1},
      {_id:'b',clientId:'one',noOfPositions:5},
      {_id:'c',clientId:'two',noOfPositions:0}
    ]}) };
  }};
  const Candidate = {aggregate:async pipeline=>{
    assert.deepEqual(pipeline[0].$match,{status:'Joined',jobId:{$in:['a','b','c']}});
    return [{_id:'a',count:4},{_id:'b',count:1}];
  }};
  assert.deepEqual(await summary(Job,Candidate,filters),{activeClients:2,activeJobs:3,positionsLeft:4});
});
test('no matching open requirements yields zero counts', async()=>{
  const Job={find:()=>({select:()=>({lean:async()=>[]})})};
  assert.deepEqual(await summary(Job,{}, {status:'Closed'}),{activeClients:0,activeJobs:0,positionsLeft:0});
});
