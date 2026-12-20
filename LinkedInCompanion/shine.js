'use strict';

function isShineProfile(url) {
  return /^https:\/\/recruiter\.shine\.com\/recruiter\/search\/profile\/[^/?#]+\/?(?:[?#].*)?$/.test(url);
}

// Runs only on the candidate page selected by the recruiter. No contact unlocking or downloads.
function readShineProfile(expected) {
  if (location.href !== expected || location.hostname !== 'recruiter.shine.com') return null;
  const visible = node => node.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  const title = document.title.split('|')[0].trim();
  const headings = [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')].filter(visible);
  const nameNode = headings.find(node => node.innerText.trim().toLowerCase() === title.toLowerCase());
  const name = nameNode?.innerText.trim() || (/\|\s*\d+\s*(?:yr|year)/i.test(document.title) ? title : '');
  if (!name) return null;
  const clean = value => value.replace(/\s+/g, ' ').trim();
  const lines = document.body.innerText.split('\n').map(clean).filter(Boolean);
  const index = lines.findIndex(line => line.toLowerCase() === name.toLowerCase());
  if (index < 0) return { name };
  const rest = lines.slice(index + 1);
  const end = rest.findIndex(line => /^(?:similar candidates|interested candidates|did you like the profile|recommended candidates)/i.test(line));
  const profileLines = rest.slice(0, end < 0 ? 150 : Math.min(150, end));
  const stop = profileLines.findIndex(line => /^(?:profile details|attached resume|summary|active\s*:|updated\s*:)/i.test(line));
  const top = profileLines.slice(0, stop < 0 ? 24 : stop);
  function field(pattern) {
    for (const [i, line] of profileLines.entries()) {
      const match = pattern.exec(line);
      if (!match) continue;
      const text = line.slice(match[0].length).trim() || profileLines[i + 1] || '';
      if (!text || /:$|^(?:not disclosed|not specified|n\/a|not available|view details)$/i.test(text)) return '';
      return text;
    }
    return '';
  }
  const years = /\b\d+\s*(?:yrs?|years?|months?)\b/i;
  const expIndex = top.findIndex(line => years.test(line));
  const summary = [...document.querySelectorAll('li')].filter(visible)
    .find(li => years.test(li.innerText) && li.innerText.length < 50 && nameNode &&
      (nameNode.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_FOLLOWING));
  const list = summary ? [...summary.parentElement.children].filter(visible).map(li => clean(li.innerText)) : [];
  const facts = list.length >= 3 && years.test(list[0]) ? list : expIndex >= 0 ? top.slice(expIndex) : [];
  const role = expIndex > 0 ? top.slice(0, expIndex).join(' ').split(/\s+(?:-|–|—|at|@)\s+/i) : [];
  const pay = /^(?:Rs\.?|₹|INR|not disclosed|not specified|\d+(?:\.\d+)?\s*(?:lacs?|lakhs?|lpa))/i;
  const locationIndex = pay.test(facts[1] || '') ? 2 : 1;
  const detail = value => value && !/[:@]|\d{7}|^\+|^(?:copy number|download|notice|preferred|view |contact)/i.test(value) ? value : '';
  const contact = top.join('\n');
  const emails = new Set((contact.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}\b/gi) || []).map(s => s.toLowerCase()));
  const phones = new Set();
  for (const match of contact.matchAll(/(?:^|[^\d])((?:\+?91[- .]?)?[6-9](?:[- .]?\d){9})(?!\d)/gm)) {
    phones.add(match[1].replace(/\D/g, '').slice(-10));
  }
  const result = {
    name,
    designation: field(/^(?:current designation|designation|job title)\s*:\s*/i) || detail(role[0]),
    currentCompany: field(/^(?:current company|employer|company)\s*:\s*/i) || detail(role.slice(1).join(' - ')),
    experience: field(/^(?:total|work) experience\s*:\s*/i) || facts[0],
    currentSalary: field(/^current (?:ctc|salary)\s*:\s*/i) || (locationIndex === 2 ? facts[1] : ''),
    location: field(/^current location\s*:\s*/i) || detail(facts[locationIndex]),
    education: field(/^(?:highest qualification|education|qualification)\s*:\s*/i) || detail(facts[locationIndex + 1]),
    expectedSalary: field(/^expected (?:ctc|salary)\s*:\s*/i),
    preferredLocation: field(/^preferred locations?\s*:\s*/i),
    noticePeriod: field(/^notice(?: period)?\s*:\s*/i),
    skills: field(/^(?:key skills|technical skills|skills)(?:\s*:\s*|$)/i),
    email: emails.size === 1 ? [...emails][0] : '',
    phone: phones.size === 1 ? [...phones][0] : ''
  };
  return Object.fromEntries(Object.entries(result).filter(([key, value]) =>
    value && value.length <= (key === 'skills' ? 2000 : 160)));
}

function encodeResume(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Unable to read resume. Select it again.'));
    reader.onload = () => resolve({ name: file.name, type: file.type, content: reader.result.split(',')[1] });
    reader.readAsDataURL(file);
  });
}

async function startShine(tab) {
  const url = tab.url;
  const suggestion = chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: readShineProfile, args: [url]
  }).then(frames => frames[0]?.result).catch(() => null);
  try {
    actor = await api('/companion/session');
  } catch (error) {
    throw Error('Shine needs the updated ATS. ' + error.message);
  }
  matches = [];
  el('actor').textContent = actor.name + ' / ' + actor.role;
  const fields = await suggestion;
  el('shineFields').hidden = el('shineFields').disabled = false;
  for (const key of ['email', 'phone']) {
    el(key).required = true;
    el(key).parentElement.firstChild.textContent = key === 'email' ? 'Email address *' : 'Mobile *';
  }
  for (const [id, value] of Object.entries(fields || {})) el(id).value = value;
  el('profile').textContent = fields?.name ? 'Shine · Review captured details' : 'Shine · Enter details manually';
  document.querySelector('footer').textContent = 'Use an authorized resume download. Missing contact details must be entered before saving.';
  el('save').hidden = true;
  const button = el('saveOnly');
  button.className = '';
  button.textContent = 'Save to ATS';
  const notice = el('shineStatus');
  let confirmed = '';
  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    try {
      const job = el('job').value;
      const file = el('resume').files[0];
      if (!job || !el('name').value.trim()) throw Error('Enter a name and select an open requirement.');
      if (!file || !/\.(pdf|docx?)$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024)
        throw Error('Select a PDF, DOC or DOCX resume up to 5 MB.');
      if ((await chrome.tabs.get(tab.id)).url !== url) throw Error('Profile changed. Reopen the extension.');
      const values = Object.fromEntries(['email', 'phone', 'designation', 'currentCompany', 'experience',
        'location', 'preferredLocation', 'currentSalary', 'expectedSalary', 'noticePeriod', 'education',
        'skills', 'recruiterNotes'].map(id => [id, el(id).value.trim()]));
      const recruiterId = actor.role === 'Recruiter' ? actor.id : el('owner').value;
      const candidateName = el('name').value.trim();
      const check = { email: values.email, phone: values.phone, companionActor: actor.id };
      const key = JSON.stringify([job, recruiterId, check]);
      notice.hidden = false;
      notice.textContent = 'Checking for duplicates…';
      const result = await api('/requirements/' + job + '/shine-check', 'POST', check);
      if (result.duplicate && confirmed !== key) {
        confirmed = key;
        notice.textContent = 'This contact exists on another requirement. Click Save to ATS again to add it here.';
        return;
      }
      notice.textContent = 'Uploading resume…';
      await api('/requirements/' + job + '/candidates', 'POST', {
        ...values, candidateName, recruiterId, contactSource: 'Shine', companionSource: 'Shine',
        companionActor: actor.id, resumeFile: await encodeResume(file)
      });
      panel.hidden = true;
      panel.open = false;
      form.reset();
      status('Shine candidate saved. Refresh Candidate Sourcing to view the profile.');
    } catch (error) {
      notice.hidden = false;
      notice.textContent = error.message;
    } finally { button.disabled = false; }
  };
  panel.hidden = false;
  panel.open = true;
}
