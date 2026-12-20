'use strict';
const origin = new URL(document.querySelector('header a').href).origin;
const apiBase = document.querySelector('header a').dataset.api || origin;
const el = id => document.getElementById(id);
const form = document.querySelector('form');
const panel = el('addPanel');
let profile, actor, atsTab, profileTab, matches, generation = 0;

function status(message, error = false) {
  el('status').textContent = message;
  el('status').className = error ? 'error' : '';
}

function canonical(url) {
  const match = /^https:\/\/(?:www\.)?linkedin\.com\/in\/([a-z0-9_%.-]{1,200})(?:\/overlay\/contact-info)?\/?(?:[?#].*)?$/i.exec(url);
  return match && 'https://www.linkedin.com/in/' + match[1];
}

// Run only in the isolated world of the trusted ATS tab. The token stays there.
async function request(base, path, method, payload, apiRoot) {
  if (location.origin !== base) return { code: 403 };
  const token = localStorage.getItem('token');
  if (!token) return { code: 401 };
  const headers = { Authorization: 'Bearer ' + token };
  let body;
  if (payload?.companionSource === 'Shine' && payload.resumeFile) {
    const { resumeFile, ...fields } = payload;
    const binary = atob(resumeFile.content);
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    body.append('resume', new Blob([bytes], { type: resumeFile.type }), resumeFile.name);
  } else if (payload) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(payload);
  }
  const response = await fetch(apiRoot + '/api/recruiter/follow-ups' + path, {
    method, redirect: 'error', cache: 'no-store',
    headers, body
  });
  return { code: response.status, data: await response.json().catch(() => null) };
}

async function api(path, method = 'GET', payload) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: atsTab }, func: request, args: [origin, path, method, payload || null, apiBase]
  });
  const { code, data } = frame.result || {};
  if (code === 401) throw Error('Sign in to ATS, then reopen this popup.');
  if (code === 403) throw Error('Your ATS account cannot perform this action.');
  if (code === 409) throw Error(data?.message || 'This record changed. Reopen to refresh.');
  if (!(code >= 200 && code < 300)) throw Error(data?.message || 'Check the ATS connection and reopen.');
  return data;
}

function showError(error) {
  status(error.message || 'Please reopen the popup.', true);
}

async function save(path, method, payload) {
  if (document.body.dataset.busy) return;
  document.body.dataset.busy = 'yes';
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  let saved = false;
  try {
    if (canonical((await chrome.tabs.get(profileTab)).url) !== profile)
      throw Error('The profile changed. Reopen the popup.');
    await api(path, method, { ...payload, companionActor: actor.id });
    saved = true;
    panel.open = false;
    form.reset();
    await refresh();
    status('Saved in Candidate Sourcing.');
  } catch (error) {
    if (saved) status('Saved. Reopen to see the latest data.', true);
    else showError(error);
  } finally {
    delete document.body.dataset.busy;
    document.querySelectorAll('button').forEach(b => b.disabled = false);
  }
}

function templates(row, add) {
  const box = add('details', '');
  add('summary', 'LinkedIn message templates', box);
  const first = row.name?.trim().split(/ +/)[0] || 'there';
  const role = row.title || 'an open position';
  const messages = {
    'Connection request': 'Hi ' + first + ', I’m ' + actor.name + ' from Jobs Territory. I’m hiring for ' + role + ' and would love to connect to share the details.',
    'First message': 'Hi ' + first + ', thanks for connecting! Would you be interested in exploring ' + role + '? I’d be happy to share the job description and answer your questions.',
    'Follow-up': 'Hi ' + first + ', following up on the ' + role + ' opportunity. Would a quick call this week work for you?',
    'Final follow-up': 'Hi ' + first + ', I’ll close the loop on ' + role + ' for now. If you’d like to discuss it later, feel free to reach out. Thank you!'
  };
  const select = add('select', '', box);
  select.setAttribute('aria-label', 'Message type');
  for (const label of Object.keys(messages)) select.add(new Option(label, label));
  const text = add('textarea', '', box);
  text.rows = 5;
  text.setAttribute('aria-label', 'Edit message before copying');
  select.selectedIndex = row.linkedinFollowedUpAt ? 3 : row.linkedinStage === 'messaged' ? 2 : row.linkedinStage === 'accepted' ? 1 : 0;
  select.onchange = () => { text.value = messages[select.value]; };
  select.onchange();
  const copy = add('button', 'Copy message', box);
  const result = add('small', '', box);
  result.setAttribute('role', 'status');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      result.textContent = 'Copied. Paste it into LinkedIn.';
    } catch {
      text.select();
      result.textContent = 'Press Ctrl+C to copy the selected text.';
    }
  };
}

function card(row) {
  const section = document.createElement('section');
  function add(tag, text, parent = section) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  add('h2', row.name);
  add('small', row.title + ' / ' + (row.recruiterId?.name || 'Unassigned'));
  const info = [row.designation, row.currentCompany, row.location].filter(Boolean).join(' / ');
  if (info) add('small', info);
  const update = (stage, extras = {}) => save('/candidates/' + row._id + '/linkedin', 'PATCH',
    { requirementId: row.requirementId, stage, companionProfile: profile, ...extras });
  if (row.contactSource === 'LinkedIn') {
    const notes = add('details', '');
    add('summary', row.recruiterNotes ? 'View or edit recruiter notes' : 'Add recruiter notes', notes);
    const input = add('textarea', '', notes);
    input.setAttribute('aria-label', 'Recruiter notes');
    input.maxLength = 2000;
    input.rows = 3;
    input.value = row.recruiterNotes || '';
    add('button', 'Save notes', notes).onclick = () => update('notes',
      { recruiterNotes: input.value, originalNotes: row.recruiterNotes || '' });
  }
  if (row.contactSource !== 'LinkedIn' || ['Lineup', 'Not interested', 'Wrong number'].includes(row.status)) {
    add('p', row.contactSource + ' / ' + row.status);
    return section;
  }
  if (row.linkedinStage === 'completed') {
    add('p', ({ replied: 'Replied', not_interested: 'Not interested' })[row.linkedinOutcome] || 'Follow-ups complete');
    return section;
  }
  templates(row, add);
  if (row.linkedinStage === 'saved') {
    add('p', 'Saved only · No request recorded');
    add('button', 'Record request sent').onclick = () => update('sent');
    return section;
  }
  const steps = {
    waiting: ['Request sent', 'Request accepted', 'accepted'],
    accepted: ['Accepted', 'First message sent', 'messaged'],
    messaged: row.linkedinFollowedUpAt ? ['Follow-up sent', 'Final follow-up sent', 'completed']
      : ['Message sent', 'Follow-up sent', 'followup']
  };
  const [state, label, stage] = steps[row.linkedinStage || 'waiting'];
  const snoozed = Date.parse(row.linkedinSnoozedUntil) > Date.now();
  const due = row.linkedinDueAt ? new Date(row.linkedinDueAt).toLocaleString() : '';
  add('p', state + (due ? (snoozed ? ' / Snoozed until ' : ' / Due ') + due : ''));
  add('button', label).onclick = () => update(stage);
  const actions = add('div', '');
  add('button', 'Replied', actions).onclick = () => update('replied');
  add('button', 'Not interested', actions).onclick = () => update('not_interested');
  if (snoozed) {
    add('button', 'Resume reminder').onclick = () => update('resume');
  } else {
    const snooze = add('select', '');
    snooze.setAttribute('aria-label', 'Snooze reminder');
    snooze.add(new Option('Snooze reminder…', ''));
    for (const days of [1, 3, 7]) snooze.add(new Option(days + (days === 1 ? ' day' : ' days'), days));
    snooze.onchange = () => { if (snooze.value) update('snooze', { days: Number(snooze.value) }); };
  }
  return section;
}

async function refresh() {
  const data = await api('/linkedin/profile?url=' + encodeURIComponent(profile));
  actor = data.actor;
  matches = data.matches;
  el('actor').textContent = actor.name + ' / ' + actor.role;
  el('matches').replaceChildren(...matches.map(card));
  status(matches.length ? 'Matching requirements' : 'No matching profiles visible to you.');
  panel.hidden = false;
  panel.open = !matches.length;
}

async function jobs() {
  const version = ++generation;
  el('job').replaceChildren(new Option('Choose a requirement', ''));
  el('owner').replaceChildren();
  const result = await api('/requirements?status=Open&limit=50&search=' + encodeURIComponent(el('search').value.trim()));
  if (version !== generation) return;
  for (const job of result.requirements) {
    const found = matches.some(row => row.requirementId === job._id);
    const option = new Option(job.title + ' / ' + job.company + ' / ' + job.location + (found ? ' (added)' : ''), job._id);
    option.disabled = found;
    el('job').add(option);
  }
  if (!result.requirements.length) status('No open requirements found.');
  else if (result.totalPages > 1) status('Showing 50 results. Refine the job title.');
  else status('Choose an open requirement.');
}

panel.ontoggle = () => {
  if (panel.open) jobs().catch(showError);
};
let timer;
el('search').oninput = () => {
  clearTimeout(timer);
  ++generation;
  el('job').replaceChildren();
  timer = setTimeout(() => jobs().catch(showError), 300);
};
el('job').onchange = async () => {
  const job = el('job').value;
  const owner = el('owner');
  owner.required = actor.role !== 'Recruiter';
  el('ownerLabel').hidden = !owner.required;
  owner.replaceChildren(new Option('Choose a recruiter', ''));
  if (!job || !owner.required) return;
  try {
    const users = await api('/requirements/' + job + '/recruiters');
    if (el('job').value !== job) return;
    for (const user of users) owner.add(new Option(user.name, user._id));
    if (!users.length) status('No allocated recruiters available.', true);
  } catch (error) { showError(error); }
};
form.onsubmit = event => {
  event.preventDefault();
  if (!el('job').value || !el('name').value.trim()) return status('Enter a name and choose a requirement.', true);
  save('/requirements/' + el('job').value + '/candidates', 'POST', {
    ...(el('email').value.trim() && { email: el('email').value.trim() }),
    saveOnly: event.submitter?.id !== 'save',
    phone: el('phone').value.trim(),
    currentCompany: el('currentCompany').value.trim(),
    designation: el('designation').value.trim(),
    location: el('location').value.trim(),
    recruiterNotes: el('recruiterNotes').value.trim(),
    candidateName: el('name').value.trim(), contactSource: 'LinkedIn', linkedinProfile: profile,
    recruiterId: actor.role === 'Recruiter' ? actor.id : el('owner').value, fromCompanion: true
  });
};

function cleanName(value) {
  const name = (value || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 120 || !/\p{L}/u.test(name) ||
      /[|@]|https?:|^(linkedin( member| user)?|profile|sign in|log in|feed|home|notifications|messaging|search results|page not found)$/i.test(name)) return '';
  return name;
}

// Runs in the active profile tab only. Ignore posts, recommendations and messaging.
function readProfile(expected) {
  if (location.href !== expected) return {};
  const visible = node => node?.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  const main = document.querySelector('#workspace, main, [role="main"]');
  const root = main?.querySelector('[aria-label="Primary content" i]') || main;
  const headings = [...(root?.querySelectorAll('h1,h2,h3,[role="heading"]') || [])]
    .filter(node => visible(node) && !node.closest('aside,[role="complementary"],article'));
  const title = document.title.replace(/^\(\d+\+?\)\s*/, '').split('|')[0].trim();
  const heading = headings.find(h => title && h.innerText.trim().startsWith(title)) ||
    headings.find(h => h.matches('h1')) || headings[0];
  const intro = heading?.closest('section') || heading?.parentElement;
  const lines = value => (value || '').split('\n').map(v => v.replace(/\s+/g, ' ').trim()).filter(Boolean);
  // Bound each section by the next heading so posts and suggested people stay out.
  function sectionText(start) {
    if (!start) return '';
    const end = headings[headings.indexOf(start) + 1];
    const range = document.createRange();
    range.setStartAfter(start);
    if (end) range.setEndBefore(end);
    else range.setEndAfter(start.parentElement);
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (!range.intersectsNode(node) || !node.textContent.trim()) continue;
      const parent = node.parentElement;
      if (visible(parent) && !parent.closest('aside,article,[role="complementary"],.visually-hidden'))
        parts.push(node.textContent.trim());
    }
    return parts.join('\n');
  }
  const bio = sectionText(headings.find(h => h.innerText.trim() === 'About'));
  const header = lines(sectionText(heading));
  const contactIndex = header.findIndex(line => /contact info/i.test(line));
  const details = header.slice(0, contactIndex >= 0 ? contactIndex + 1 : 6)
    .map(line => line.replace(/[·•]?\s*contact info.*$/i, '').replace(/\s*[·•]\s*$/, '').trim())
    .filter(line => line && !/^[·•]?\s*(?:1st|2nd|3rd\+?|verified|she\/her|he\/him|they\/them)$/i.test(line));
  const contact = [...document.querySelectorAll('[role="dialog"],dialog,.pv-contact-info')]
    .find(node => visible(node) && (/\/overlay\/contact-info/.test(location.pathname) ||
      /contact info/i.test(node.innerText) || node.matches('.pv-contact-info')));
  const phones = new Map();
  const addresses = new Set();
  for (const block of [header.join('\n'), bio, contact?.innerText]) {
    if (!block) continue;
    for (const line of block.split('\n')) {
      if (block !== contact?.innerText && !/\b(phone|mobile|tel|call|whatsapp|contact)\b|\+\d/i.test(line)) continue;
      for (const match of line.matchAll(/(?:^|[^\w+])(\+?\d[\d ().-]{8,22}\d)(?!\w)/g)) {
        const digits = match[1].replace(/\D/g, '');
        if (digits.length >= 10 && digits.length <= 15)
          phones.set(digits, (match[1].startsWith('+') ? '+' : '') + digits);
      }
    }
    const emails = block.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}\b/gi) || [];
    for (const email of emails) {
      if (email.length <= 254) addresses.add(email.toLowerCase());
    }
  }
  function text(root, selector) {
    const node = root?.querySelector(selector);
    return visible(node) ? node.innerText.trim().split('\n')[0].slice(0, 160) : '';
  }
  const headline = text(intro, '.text-body-medium, [data-field="headline"]') ||
    details.find(line => /\s+(?:at|@)\s*/i.test(line) && !line.includes(',')) || details[0] || '';
  const place = contactIndex >= 0 && details.length > 1 ? details.at(-1) : '';
  const locationLabel = place && !/[@|]|\d+ connections|followers/i.test(place) ? place.slice(0, 160) : '';
  const experience = headings.find(h => h.innerText.trim() === 'Experience');
  const next = headings[headings.indexOf(experience) + 1];
  const jobs = [...(root?.querySelectorAll('a[href*="/company/"]') || [])].filter(link =>
    experience && visible(link) && (experience.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING) &&
    (!next || (link.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)) &&
    /\bPresent\b/i.test(link.innerText) && !link.closest('aside,article,[role="complementary"]'));
  const entry = jobs.length === 1 ? lines(jobs[0].innerText) : [];
  const jobTitle = entry.length >= 3 ? entry[0] : '';
  const employer = entry.length >= 3 ? entry[1].split(' · ')[0] : '';
  const companyButton = header[contactIndex + 1];
  const matchingCompany = contactIndex >= 0 && companyButton?.length > 1 &&
    headline.toLowerCase().includes(companyButton.toLowerCase()) ? companyButton : '';
  const role = headline.match(/^([^|•]+?)\s+(?:at\s+|@\s*)([^|•]+)(?:[|•]|$)/i);
  const current = [...(document.querySelector('main #experience')?.closest('section')?.querySelectorAll('li') || [])]
    .filter(node => visible(node) && /\bPresent\b/i.test(node.innerText) && !node.querySelector('li'));
  const job = current.length === 1 ? current[0] : null;
  const company = text(job, '.t-14.t-normal:not(.t-black--light) span[aria-hidden="true"]').split(' · ')[0];
  return {
    phone: phones.size === 1 ? [...phones.values()][0] : '',
    location: text(intro, '.text-body-small.inline.t-black--light, [data-field="location"]') || locationLabel,
    designation: jobTitle || text(job, '.t-bold span[aria-hidden="true"]') || role?.[1].trim() || '',
    currentCompany: employer || company || matchingCompany || text(intro, 'button[aria-label*="Current company" i]') || role?.[2].trim() || '',
    name: visible(heading) ? heading.innerText : '',
    email: addresses.size === 1 ? [...addresses][0] : ''
  };
}

async function suggestedContact(tab) {
  const title = (tab.title || '').replace(/^\s*\(\d+\+?\)\s*/, '');
  const fromTitle = cleanName(title.match(/^(.+?)\s*\|\s*LinkedIn\s*$/i)?.[1]);
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [tab.url],
      func: readProfile
    });
    return { ...frame?.result, name: cleanName(frame?.result?.name) || fromTitle, email: frame?.result?.email || '' };
  } catch {
    return { name: fromTitle, email: '' };
  }
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  profileTab = tab.id;
  profile = canonical(tab.url);
  const shine = isShineProfile(tab.url);
  if (!profile && !shine) return status('Open one Shine Recruiter or LinkedIn member profile, then click this extension.');
  el('profile').textContent = shine ? 'Shine Recruiter' : profile.split('/').pop();
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getManifest().host_permissions[0] });
  atsTab = tabs.find(t => new URL(t.url).origin === origin)?.id;
  if (!atsTab) return status('Open ATS and sign in in this Chrome profile. Keep the ATS tab open.');
  if (shine) return startShine(tab);
  const edited = new Set();
  for (const id of ['name', 'email', 'phone', 'currentCompany', 'designation', 'location']) el(id).oninput = () => edited.add(id);
  const suggestion = suggestedContact(tab);
  await refresh();
  const fields = await suggestion;
  for (const id of ['name', 'email', 'phone', 'currentCompany', 'designation', 'location']) {
    if (!edited.has(id) && document.activeElement !== el(id)) el(id).defaultValue = fields[id] || '';
  }
}
start().catch(showError);
