const manual = ['LinkedIn','Naukri','Other'];
const sourceField = name => ['source','profilesource','candidatesource','contactsource'].includes(String(name).toLowerCase().replace(/[^a-z0-9]/g,''));
function profileSource(stored, submitted) {
  // The source saved by Candidate Sourcing takes precedence over form input.
  if (stored === 'Shine' || manual.includes(stored)) return stored;
  return manual.includes(submitted) ? submitted : null;
}
module.exports={profileSource,sourceField};
