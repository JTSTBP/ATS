const test=require('node:test');
const assert=require('node:assert/strict');
const {defaults,workHours,level,missing,validCalendar}=require('../services/workflow');
const ist=day=>new Date(day+':00+05:30');
test('office time excludes nights, Sundays and company holidays',()=>{
 const start=ist('2026-12-26T16:30'),end=ist('2026-12-28T11:00');
 assert.equal(workHours(start,end),3.5);
 assert.equal(workHours(start,end,{...defaults,holidays:['2026-12-28']}),1.5);
 assert.equal(workHours(ist('2026-12-21T09:00'),ist('2026-12-28T09:00')),54);
 assert.equal(workHours(end,start),0);
});
test('threshold transitions include the exact boundary and job overrides',()=>{
 const start=ist('2026-12-21T09:00');
 assert.equal(level('New',start,ist('2026-12-21T12:59'),defaults),0);
 assert.equal(level('New',start,ist('2026-12-21T13:00'),defaults),1);
 assert.equal(level('New',start,ist('2026-12-21T17:00'),defaults),2);
 assert.equal(level('New',start,ist('2026-12-23T15:00'),defaults),3);
 assert.equal(level('New',start,ist('2026-12-21T13:00'),defaults,{New:[1,2,3]}),3);
 assert.equal(validCalendar({...defaults,limits:{...defaults.limits,New:[8,4,2]}}),false);
 assert.equal(validCalendar({...defaults,holidays:['2026-02-31']}),false);
});
test('optional questions, choices and legacy text use consistent validation',()=>{
 const job={screeningQuestions:['A','B','C','D'],screeningRules:[{question:'A',type:'Number'},{question:'B',type:'Choice',options:['First','Second']},{question:'C',required:false}]};
 const a=['0','First','','yes'].map((answer,i)=>({answer,question:job.screeningQuestions[i]}));
 assert.deepEqual(missing(job,a),[]);
 a[0].answer='two';a[1].answer='Other';a[3].answer=' ';
 assert.deepEqual(missing(job,a).map(r=>r.question),['A','B','D']);
});
