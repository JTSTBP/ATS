const test = require('node:test');
const assert = require('node:assert/strict');
const { getLineupForm, validateLineupFields } = require('../services/lineupConversion');
const { hasScore } = require('../utils/recruiterScore');
const profile = {name:'Sample',email:'sample@example.invalid',phoneNumber:'9876543210'};
test('lineup always requires exactly one recruiter score and ignores mentor fields',()=>{
  for (const candidateFields of [[],[{name:'ATS_Score',type:'text'},{name:'Shortlist ATS Score',type:'number'}]]) {
    const {fields,values}=getLineupForm(profile,{candidateFields});
    assert.equal(fields.filter(f=>/score/i.test(f.name)).length,1);
    assert.equal(fields.find(f=>f.name==='ATS Score').required,true);
    for(const value of ['',undefined,null,'  ','abc',false,[],101,-1]) {
      assert.ok(validateLineupFields(fields,{...values,'ATS Score':value}).errors.length);
    }
    for(const value of [0,'72.5','100']){
      const result=validateLineupFields(fields,{...values,'ATS Score':value,'Shortlist ATS Score':'80'});
      assert.deepEqual(result.errors,[]);
      assert.equal(result.dynamicFields['ATS Score'],String(value));
      assert.equal(result.dynamicFields['Shortlist ATS Score'],undefined);
    }
  }
});
test('old recruiter scores include zero and aliases, independent of mentor score',()=>{
  assert.equal(hasScore({'ATS Score':0}),true);
  assert.equal(hasScore({'Recruiter_ATS_Score':'82%'}),true);
  assert.equal(hasScore({'Shortlist ATS Score':93,'ATS Score':''}),false);
});
