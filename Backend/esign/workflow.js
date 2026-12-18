const { randomInt } = require('node:crypto');
const { routeAfterSignatures } = require('./vendor/signing-steps');
const { check, commit, file, putFile, history, queue, seal, hash, mac, token, now } = require('./store');
const pdf = require('./pdf');
const active = ['Sent', 'Viewed', 'Awaiting Signature', 'Partially Signed'];
const hour = 3600000;
const enabled = (d) => active.includes(d.status) && Date.parse(d.expires) > Date.now();
const linkActive = (d, a) => enabled(d) && a?.status === 'notified';
function revoke(a) {
  for (const key of ['link', 'invitation', 'session', 'otp', 'sessionEnd', 'otpEnd']) delete a[key];
}
async function end(s, t, d, status) {
  d.status = status;
  for (const a of d.signers) {
    revoke(a);
    if (!a.signed && a.status !== 'declined') a.status = status.toLowerCase();
  }
  await s.jobs.updateMany(
    { doc: d.id, state: 'queued' },
    { $set: { state: 'cancelled' }, $unset: { data: 1 } },
    { session: t },
  );
}
async function advance(s, t, d) {
  const { waiting, next } = routeAfterSignatures(d.signers);
  if (waiting.length) return;
  for (const a of next) {
    const raw = token();
    a.invitation = seal('invite:' + d.id + ':' + a.email, raw).toString('base64');
    a.status = 'notified';
    a.link = hash(raw);
    a.invited = now();
    a.reminders = 0;
    await queue(s, t, d, 'invite', a.email, { raw });
    const times = new Set([
      ...d.intervals.map((n) => Date.now() + hour * n),
      Date.parse(d.expires) - 24 * hour,
    ]);
    for (const due of [...times].sort((a, b) => a - b)) {
      if (due > Date.now() + hour - 1000 && due < Date.parse(d.expires))
        await queue(s, t, d, 'reminder', a.email, { raw }, due);
    }
  }
  if (!next.length) {
    check(
      d.signers.every((a) => a.signed),
      'Incomplete workflow',
    );
    await end(s, t, d, 'Finalizing');
    await queue(s, t, d, 'finish', '');
  }
}
async function issue(s, t, d, settings, user) {
  check(
    d.status === 'Draft' && d.original && d.signers.length && d.fields.length,
    'Prepare a draft first',
    409,
  );
  check(settings.consent.trim().length >= 20, 'Admin must configure approved consent first');
  check(
    Date.parse(d.expires) > Date.now() + 60000 && Date.parse(d.expires) < Date.now() + 366 * 24 * hour,
    'Invalid expiry',
  );
  check(
    d.signers.every((a, i) => d.fields.some((f) => f.owner === i && f.type === 'Signature' && f.required)),
    'Each signer needs a required signature',
  );
  check(
    d.signers.every((a) => !a.company || settings.authorized.includes(a.email)),
    'Unauthorized company signatory',
  );
  check(
    !d.fields.some((f, i) =>
      d.fields
        .slice(i + 1)
        .some(
          (g) =>
            f.page === g.page && f.x < g.x + g.w && g.x < f.x + f.w && f.y < g.y + g.h && g.y < f.y + f.h,
        ),
    ),
    'Fields overlap',
  );
  await pdf.inspect(await file(s, d.original, t));
  d.sent = now();
  d.sender = user.email;
  d.status = 'Sent';
  d.consent = settings.consent;
  d.intervals = settings.intervals;
  d.reference = token();
  await advance(s, t, d);
}
async function complete(s, t, d) {
  const events = await history(s, d, t);
  const result = await pdf.complete(await file(s, d.original, t), d, events);
  d.signed = await putFile(s, t, d.id, result.signed);
  d.certificate = await putFile(s, t, d.id, result.certificate);
  d.status = 'Completed';
  await s.verifications.insertOne(
    { _id: hash(d.reference), doc: d.id, digest: d.signed.digest, pem: result.pem },
    { session: t },
  );
}
function secureSigner(d, credential, session) {
  check(typeof credential === 'string' && /^[A-Za-z0-9_-]{43}$/.test(credential), 'Invalid access', 403);
  const a = d.signers.find((x) => x[session ? 'session' : 'link'] === hash(credential));
  check(linkActive(d, a) && (!session || a.sessionEnd > Date.now()), 'Link or session unavailable', 403);
  return a;
}
async function otp(s, t, d, a) {
  check(
    !a.requested || Date.now() - a.requested >= 60000,
    'Wait a minute before requesting another code',
    429,
  );
  check((a.challenges || 0) < 12 && (a.failures || 0) < 10, 'Too many verification attempts', 429);
  const value = String(randomInt(100000, 1000000));
  a.requested = Date.now();
  a.challenges = (a.challenges || 0) + 1;
  a.otpEnd = Date.now() + 600000;
  a.otp = mac(a.link + value);
  await queue(s, t, d, 'otp', a.email, { value });
}
function verify(a, value) {
  check(a.otp && a.otpEnd > Date.now() && (a.failures || 0) < 10, 'Request a new verification code', 403);
  if (typeof value !== 'string' || mac(a.link + value) !== a.otp) {
    a.failures = (a.failures || 0) + 1;
    if (a.failures % 5 === 0) delete a.otp;
    return null;
  }
  const raw = token();
  delete a.otp;
  a.session = hash(raw);
  a.sessionEnd = Date.now() + 900000;
  a.verified = now();
  delete a.consent;
  return raw;
}
async function sign(s, t, d, a, body, ip) {
  check(
    a.consent && body.intent === true && body.digest === d.original.digest,
    'Consent and reviewed version required',
    409,
  );
  const index = d.signers.indexOf(a),
    answers = {};
  check(body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers));
  const assigned = d.fields.filter((f) => f.owner === index);
  check(
    Object.keys(body.answers).every((key) => assigned.some((f) => f.id === key)),
    'Unassigned field',
    403,
  );
  for (const f of assigned) {
    const automatic = {
      'Full name': a.name,
      Email: a.email,
      Date: new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }),
    };
    let value = automatic[f.type] ?? body.answers[f.id];
    if (f.type === 'Checkbox') value = value === true ? 'X' : '';
    if (value) answers[f.id] = value;
  }
  a.signed = now();
  a.versionHash = d.original.digest;
  a.ip = ip;
  a.answers = answers;
  await pdf.stamp(await pdf.inspect(await file(s, d.original, t)), d);
  a.status = 'signed';
  revoke(a);
  await s.jobs.updateMany(
    { doc: d.id, recipient: a.email, state: 'queued' },
    { $set: { state: 'cancelled' }, $unset: { data: 1 } },
    { session: t },
  );
  d.status = 'Partially Signed';
  await advance(s, t, d);
}
module.exports = { active, enabled, linkActive, issue, end, otp, verify, secureSigner, sign, complete };
