const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const {
  connectStore,
  limit,
  check,
  commit,
  load,
  file,
  putFile,
  history,
  settings,
  queue,
  id,
  hash,
  token,
  now,
  seal,
  read,
} = require('./store');
const flow = require('./workflow');
const pdf = require('./pdf');
const worker = require('./worker');
const { normalizeSigningSteps } = require('./vendor/signing-steps');
const email = (v) =>
  typeof v === 'string' && v.length <= 180 && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v);
function text(v, max = 180) {
  check(typeof v === 'string' && v.length <= max && v.trim() && !/[\r\n]/.test(v), 'Check text fields');
  return pdf.printable(v.trim());
}
function admin(req, res, next) {
  if (req.user.designation !== 'Admin') return res.sendStatus(403);
  next();
}
function staff(req, res, next) {
  if (!req.user || req.user.isDisabled || !['Admin', 'Finance'].includes(req.user.designation))
    return res.sendStatus(403);
  next();
}
const ref = (req) => String(req.user._id);
function safe(d, full = false) {
  const { signers, head, fields, content, values, original, signed, certificate, request, ...rest } = d;
  const people = signers.map(
    ({ name, email, status, signingStep, company, signed, verified, invitationSent, viewed, reminded }) => ({
      name,
      email,
      status,
      signingStep,
      company,
      signed,
      verified,
      invitationSent,
      viewed,
      reminded,
    }),
  );
  return {
    ...rest,
    signers: people,
    digest: original?.digest,
    finalHash: signed?.digest,
    ...(full ? { fields, content, values } : {}),
  };
}
const people = {
  client: [
    require('../models/Client'),
    ['companyName', 'pocs.name', 'pocs.email'],
    'companyName address billingDetails gstNumber pocs agreementPercentage flatPayAmount',
  ],
  employee: [
    require('../models/Users'),
    ['name', 'email'],
    'name email department phone dateOfJoining designation',
  ],
  candidate: [
    require('../models/CandidatesByJob'),
    ['dynamicFields.Name', 'dynamicFields.Email', 'dynamicFields.Candidate Name'],
    'dynamicFields',
  ],
};
async function party(v) {
  if (!v) return null;
  check(
    ['candidate', 'client', 'employee'].includes(v.kind) &&
      typeof v.id === 'string' &&
      /^[a-f\d]{24}$/i.test(v.id),
  );
  check(await people[v.kind][0].exists({ _id: v.id }), 'Linked ATS record unavailable');
  return { kind: v.kind, id: v.id };
}
function placeholders(obj) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length <= 80);
  for (const [key, value] of Object.entries(obj)) {
    check(
      /^[a-z][a-z0-9_]{0,59}$/.test(key) &&
        key !== 'constructor' &&
        typeof value === 'string' &&
        value.length <= 5000,
    );
  }
  return obj;
}
function preparePeople(list) {
  check(Array.isArray(list) && list.length <= 12, 'Maximum 12 signers');
  const used = new Set();
  let steps;
  try {
    steps = normalizeSigningSteps(list.map((a) => a.signingStep));
  } catch {
    check(false, 'Use increasing signing steps');
  }
  return list.map((a, i) => {
    check(email(a.email) && !used.has(a.email.toLowerCase()), 'Use distinct valid email addresses');
    used.add(a.email.toLowerCase());
    return {
      name: text(a.name, 90),
      email: a.email.toLowerCase(),
      status: 'pending',
      signOrder: i + 1,
      signingStep: steps[i],
      company: a.company === true,
    };
  });
}
async function create(s, t, req, base) {
  const numberYear = now().slice(0, 4);
  const prefix = 'JT-' + (base.type === 'Offer' ? 'OFFER' : 'AGR') + '-' + numberYear;
  const counter = await s.counters.findOneAndUpdate(
    { _id: prefix },
    { $inc: { n: 1 } },
    { upsert: true, returnDocument: 'after', session: t },
  );
  return {
    ...base,
    id: id(),
    number: prefix + '-' + String(counter.n).padStart(5, '0'),
    version: 0,
    request: ref(req) + ':' + text(req.get('Idempotency-Key'), 100),
    created: now(),
    creator: ref(req),
    creatorName: req.user.name,
    status: 'Draft',
  };
}
async function edit(s, t, d, b) {
  check(d.status === 'Draft', 'Only drafts are editable', 409);
  if (b.title !== undefined) d.title = text(b.title);
  if (b.party !== undefined) d.party = await party(b.party);
  if (b.values !== undefined) d.values = placeholders(b.values);
  if (b.expires !== undefined) {
    check(typeof b.expires === 'string' && Number.isFinite(Date.parse(b.expires)), 'Choose an expiry');
    d.expires = new Date(b.expires).toISOString();
  }
  if (b.signers) d.signers = preparePeople(b.signers);
  if (b.content !== undefined) {
    check(!d.content || b.content, 'Replace the document source before clearing text');
    check(typeof b.content === 'string' && b.content.length <= 50000);
    d.content = b.content;
  }
  if (d.content) {
    const bytes = await pdf.render(pdf.merge(d.content, d.values));
    d.original = await putFile(s, t, d.id, bytes);
  }
  if (b.fields || d.fields.length) {
    const list = b.fields || d.fields;
    if (list.length) d.fields = pdf.fields(list, d.signers, await pdf.inspect(await file(s, d.original, t)));
    else d.fields = [];
  }
}
function sendFile(res, bytes) {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'attachment; filename="document.pdf"',
  });
  res.send(bytes);
}
function router(options = {}) {
  // Dedicated sub-app scopes trusted-proxy rules to the signing service.
  const r = express();
  r.disable('x-powered-by');
  const proxies = (process.env.ESIGN_TRUSTED_PROXIES || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  r.set('trust proxy', proxies.length ? proxies : false);
  let ready;
  function init() {
    if (!ready)
      ready = (options.store ? Promise.resolve(options.store) : connectStore())
        .then((s) => {
          if (!options.store) worker.start(s);
          return s;
        })
        .catch((error) => {
          ready = null;
          throw error;
        });
    return ready;
  }
  if (!options.store) init().catch(() => console.error('E-sign unavailable'));
  r.use((req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    });
    if (process.env.NODE_ENV === 'production' && !req.secure) return res.sendStatus(403);
    next();
  });
  r.use(express.json({ limit: '512kb', strict: true }));
  const api = (method, path, fn, ...guards) =>
    r[method](path, ...guards, async (req, res) => {
      const s = await init();
      if (!req.user) await limit(s, 'ip:' + req.ip, 80, 60);
      else await limit(s, 'staff:' + ref(req), 240, 60);
      const cfg = await settings(s);
      check(cfg.enabled || path === '/settings' || path === '/health', 'Signing paused', 503);
      const result = await fn(s, req, res, cfg);
      if (!res.headersSent) res.json(result);
    });
  api('post', '/public/verify', async (s, req) => {
    const { reference, digest } = req.body;
    check(typeof reference === 'string' && typeof digest === 'string');
    const v = await s.verifications.findOne({ _id: hash(reference) });
    if (!v || v.digest !== digest) return { valid: false };
    const d = await load(s, v.doc);
    if (d.status !== 'Completed' || d.reference !== reference || d.signed.digest !== digest)
      return { valid: false };
    await history(s, d);
    const bytes = await file(s, d.signed);
    return { valid: hash(bytes) === digest && pdf.verifySeal(bytes, v.pem) };
  });
  api('post', '/public/:action', async (s, req, res) => {
    const { action } = req.params;
    const { link, session, code } = req.body;
    const first = ['request-otp', 'verify-otp'].includes(action);
    check(typeof link === 'string' && link.length === 43, 'Invalid link', 403);
    await limit(s, 'link:' + hash(link), 40, 60);
    const result = await s.tx(async (t) => {
      const row = await s.documents.findOne({ links: hash(link) }, { session: t });
      check(row, 'Link unavailable', 403);
      const d = read(row._id, row.data.buffer);
      const a = flow.secureSigner(d, link, false);
      if (!first) check(flow.secureSigner(d, session, true) === a, 'Access denied', 403);
      let response = { ok: true };
      if (action === 'request-otp') await flow.otp(s, t, d, a);
      else if (action === 'verify-otp') {
        const credential = flow.verify(a, code);
        if (credential) {
          a.viewed = now();
          if (d.status === 'Sent') d.status = 'Viewed';
          response = {
            session: credential,
            title: d.title,
            sender: d.sender,
            name: a.name,
            email: a.email,
            fields: d.fields.filter((f) => f.owner === d.signers.indexOf(a)),
            consent: d.consent,
            digest: d.original.digest,
            expires: d.expires,
          };
        } else response = { denied: true };
      } else if (action === 'pdf') return { bytes: await file(s, d.original, t) };
      else if (action === 'consent') {
        check(req.body.accept === true && req.body.digest === d.original.digest);
        a.consent = now();
        if (d.status === 'Viewed') d.status = 'Awaiting Signature';
      } else if (action === 'decline') {
        a.status = 'declined';
        await flow.end(s, t, d, 'Declined');
      } else if (action === 'complete') await flow.sign(s, t, d, a, req.body, req.ip);
      else check(false, 'Unknown action', 404);
      await commit(s, t, d, response.denied ? 'OTP rejected' : action, a.email, req.ip);
      return response;
    });
    check(!result.denied, 'Invalid verification code', 403);
    if (result.bytes) return sendFile(res, result.bytes);
    return result;
  });
  r.use(options.auth || protect, staff);
  api('get', '/health', async (s) => {
    const heartbeat = await s.settings.findOne({ _id: 'heartbeat' });
    return { database: s.db.name, heartbeat: heartbeat?.at, storage: 'Encrypted binary objects' };
  });
  api('get', '/settings', async (s, req, res, cfg) => cfg, admin);
  api(
    'patch',
    '/settings',
    async (s, req, res, cfg) => {
      const b = req.body;
      check(Array.isArray(b.authorized) && b.authorized.length <= 30 && b.authorized.every(email));
      check(
        Array.isArray(b.intervals) &&
          b.intervals.length <= 7 &&
          b.intervals.every((n) => Number.isInteger(n) && n > 0 && n <= 8760),
      );
      check(Number.isInteger(b.days) && b.days > 0 && b.days <= 365);
      check(
        Array.isArray(b.daysOfWeek) &&
          b.daysOfWeek.length &&
          b.daysOfWeek.every((n) => Number.isInteger(n) && n >= 0 && n <= 6),
      );
      check(
        Number.isInteger(b.start) &&
          Number.isInteger(b.end) &&
          b.start >= 0 &&
          b.start < b.end &&
          b.end <= 24,
      );
      const next = {
        ...cfg,
        company: text(b.company),
        consent: text(b.consent, 2500),
        authorized: b.authorized.map((x) => x.toLowerCase()),
        intervals: b.intervals,
        days: b.days,
        retention: text(b.retention, 500),
        enabled: b.enabled === true,
        financeCancel: b.financeCancel === true,
        start: b.start,
        end: b.end,
        daysOfWeek: b.daysOfWeek,
      };
      await s.tx(async (t) => {
        await s.settings.updateOne(
          { _id: 'config' },
          { $set: { data: seal('config', next) } },
          { upsert: true, session: t },
        );
        const key = id();
        await s.events.insertOne(
          {
            _id: key,
            doc: 'settings',
            seq: key,
            at: now(),
            data: seal(key, {
              action: 'Settings updated',
              actor: ref(req),
              at: now(),
              ip: req.ip,
              change: hash(JSON.stringify(next)),
            }),
          },
          { session: t },
        );
      });
      return next;
    },
    admin,
  );
  api('get', '/contacts', async (s, req) => {
    const { kind, q } = req.query;
    check(
      ['employee', 'candidate', 'client'].includes(kind) &&
        typeof q === 'string' &&
        q.trim().length >= 2 &&
        q.length <= 65,
    );
    const [Model, keys, select] = people[kind];
    const re = new RegExp(q.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'i');
    const rows = await Model.find({ $or: keys.map((k) => ({ [k]: re })) })
      .select(select)
      .limit(15)
      .lean();
    return rows.map((v) => {
      const f = v.dynamicFields || {},
        p = v.pocs?.[0] || {};
      return {
        kind,
        id: String(v._id),
        name: v.name || p.name || f.Name || f['Candidate Name'] || v.companyName,
        email: v.email || p.email || f.Email || '',
        company: v.companyName,
        phone: v.phone || p.phone || f.Phone,
        address: v.address,
        gst: v.gstNumber,
        billing: v.billingDetails?.[0]?.address,
        percentage: v.agreementPercentage,
        fee: v.flatPayAmount,
        department: v.department,
        designation: v.designation,
        joining: v.dateOfJoining,
      };
    });
  });
  api('get', '/documents', async (s, req) => {
    const q = req.query,
      match = {};
    const page = Math.max(1, Math.min(100000, parseInt(q.page) || 1));
    if (q.from || q.to) {
      match.created = {};
      if (q.from) match.created.$gte = new Date(text(q.from)).toISOString();
      if (q.to) match.created.$lt = new Date(text(q.to)).toISOString();
    }
    if (q.party) match.party = text(q.party);
    const counts = { total: 0, Offer: 0, Agreement: 0, pending: 0, attention: 0 };
    const items = [];
    let total = 0;
    for await (const row of s.documents
      .find(match)
      .sort({ created: q.order === 'oldest' ? 1 : -1, _id: 1 })) {
      const d = read(row._id, row.data.buffer);
      if (!!d.archived !== (q.archived === 'true')) continue;
      const index = [
        d.number,
        d.title,
        d.creatorName,
        d.party?.id,
        ...d.signers.flatMap((a) => [a.name, a.email]),
      ]
        .join(' ')
        .toLowerCase();
      if (q.search && !index.includes(text(q.search).toLowerCase())) continue;
      const flags = ['total', d.type, d.status];
      if (flow.active.includes(d.status)) flags.push('pending');
      if (d.signers.some((a) => a.company && a.status === 'notified')) flags.push('counter');
      if (flow.active.includes(d.status) && Date.parse(d.expires) < Date.now()) flags.push('overdue');
      if (
        flow.active.includes(d.status) &&
        Date.parse(d.expires) >= Date.now() &&
        Date.parse(d.expires) < Date.now() + 7 * 86400000
      )
        flags.push('upcoming');
      if (
        d.attention ||
        d.status === 'Failed' ||
        (flow.active.includes(d.status) && Date.parse(d.expires) < Date.now() + 86400000)
      )
        flags.push('attention');
      for (const k of flags) counts[k] = (counts[k] || 0) + 1;
      if (q.filter && !flags.includes(q.filter)) continue;
      if (Math.floor(total++ / 20) === page - 1) items.push(safe(d));
    }
    return { items, counts, total };
  });
  api('post', '/documents', async (s, req, res, cfg) =>
    s.tx(async (t) => {
      const b = req.body;
      check(['Offer', 'Agreement'].includes(b.type));
      const request = ref(req) + ':' + text(req.get('Idempotency-Key'), 100);
      const prior = await s.documents.findOne({ request }, { session: t });
      if (prior) return safe(read(prior._id, prior.data.buffer), true);
      const d = await create(s, t, req, {
        title: text(b.title),
        type: b.type,
        signers: [],
        fields: [],
        values: {},
        content: '',
        expires: new Date(Date.now() + cfg.days * 86400000).toISOString(),
      });
      if (b.template) {
        const row = await s.templates.findOne({ _id: text(b.template), archived: false }, { session: t });
        check(row, 'Template unavailable');
        check(row.type === b.type, 'Template type mismatch');
        const source = read(row._id, row.data.buffer);
        check(
          !b.bulk ||
            (source.content &&
              source.content.includes('{{candidate_name}}') &&
              source.content.includes('{{candidate_email}}')),
          'Bulk offers require name and email placeholders',
        );
        Object.assign(d, {
          template: row._id,
          content: source.content,
          fields: source.fields,
          original: source.original,
        });
      }
      await edit(s, t, d, b);
      await commit(s, t, d, 'Draft created', ref(req), req.ip);
      return safe(d, true);
    }),
  );
  api('get', '/documents/:id', async (s, req) => safe(await load(s, req.params.id), true));
  api('get', '/documents/:id/events', async (s, req) =>
    s.tx(async (t) => history(s, await load(s, req.params.id, t), t)),
  );
  api('get', '/documents/:id/:kind', async (s, req, res) => {
    const d = await load(s, req.params.id);
    check(['original', 'signed', 'certificate'].includes(req.params.kind));
    const bytes = await file(s, d[req.params.kind]);
    if (req.params.kind !== 'original') {
      check(d.status === 'Completed');
      const v = await s.verifications.findOne({ _id: hash(d.reference) });
      pdf.verifySeal(bytes, v.pem);
    }
    return sendFile(res, bytes);
  });
  async function change(s, req, res, cfg) {
    const op = req.params.action || 'edit';
    return s.tx(async (t) => {
      const d = await load(s, req.params.id, t);
      check(String(d.version) === req.get('If-Match'), 'Document changed. Reload to continue.', 409);
      const b = req.body;
      if (op === 'edit') await edit(s, t, d, b);
      else if (op === 'upload') {
        check(d.status === 'Draft' && Buffer.isBuffer(b));
        await pdf.inspect(b);
        d.original = await putFile(s, t, d.id, b);
        d.fields = [];
        d.content = '';
      } else if (op === 'send') {
        check(!d.archived && b.confirm === true && b.digest === d.original?.digest, 'Confirm the preview');
        if (!options.store) worker.configured();
        await pdf.validateSeal();
        await flow.issue(s, t, d, cfg, req.user);
      } else if (op === 'cancel') {
        check(req.user.designation === 'Admin' || cfg.financeCancel, 'Admin required', 403);
        check(flow.active.includes(d.status) || d.status === 'Draft', 'Cannot cancel', 409);
        d.cancelled = now();
        d.cancelledBy = ref(req);
        await flow.end(s, t, d, 'Cancelled');
      } else if (op === 'remind') {
        const a = d.signers.find((a) => a.email === b.email);
        check(
          flow.linkActive(d, a) &&
            a.invitationSent &&
            a.reminders < 8 &&
            Date.now() - Date.parse(a.requestedReminder || a.reminded || a.invitationSent) >= 3600000,
          'Wait one hour or check signer status',
          409,
        );
        a.requestedReminder = now();
        await queue(s, t, d, 'manual', a.email, {
          raw: read('invite:' + d.id + ':' + a.email, Buffer.from(a.invitation, 'base64')),
        });
      } else if (op === 'archive') {
        check(!flow.active.includes(d.status) && d.status !== 'Finalizing');
        d.archived = !d.archived;
      } else if (op === 'duplicate') {
        const copy = await create(s, t, req, {
          type: d.type,
          title: d.title,
          party: d.party,
          template: d.template,
          previous: d.id,
          content: d.content,
          values: d.values,
          fields: d.fields,
          original: d.original,
          signers: preparePeople(d.signers),
          expires: new Date(Date.now() + cfg.days * 86400000).toISOString(),
        });
        await commit(s, t, copy, 'Duplicated from ' + d.number, ref(req), req.ip);
        return safe(copy, true);
      } else check(false, 'Unknown operation', 404);
      await commit(s, t, d, op, ref(req), req.ip);
      return safe(d, true);
    });
  }
  api('patch', '/documents/:id', change);
  api(
    'post',
    '/documents/:id/upload',
    change,
    express.raw({ type: 'application/pdf', limit: '6mb' }),
    (req, res, next) => {
      req.params.action = 'upload';
      next();
    },
  );
  api('post', '/documents/:id/:action', change);
  api('get', '/templates', async (s) =>
    (await s.templates.find({ archived: false }).sort({ version: -1 }).limit(150).toArray()).map(
      ({ _id, version, family, title, type }) => ({ id: _id, version, family, title, type }),
    ),
  );
  api('post', '/templates', async (s, req) => {
    const d = await load(s, text(req.body.doc));
    check(d.original && d.status === 'Draft', 'Prepare a draft first');
    const key = id(),
      family = req.body.family ? text(req.body.family) : key;
    const latest = await s.templates.findOne({ family }, { sort: { version: -1 } });
    check(!req.body.family || latest?.type === d.type);
    const version = (latest?.version || 0) + 1;
    await s.templates.insertOne({
      _id: key,
      family,
      version,
      type: d.type,
      title: text(req.body.title),
      archived: false,
      creator: ref(req),
      data: seal(key, { content: d.content, fields: d.fields, original: d.content ? undefined : d.original }),
    });
    return { id: key, version };
  });
  api('post', '/templates/:id/archive', async (s, req) => ({
    changed: (await s.templates.updateOne({ _id: req.params.id }, { $set: { archived: true } }))
      .modifiedCount,
  }));
  async function events(s, req) {
    const query = req.path === '/notifications' ? { doc: { $ne: 'settings' } } : {};
    const rows = await s.events
      .find(query)
      .sort({ at: -1 })
      .skip(Math.min(100000, Math.max(0, Number(req.query.offset) || 0)))
      .limit(40)
      .toArray();
    const seen = await s.reads.findOne({ _id: ref(req) });
    return rows.map((r) => {
      const e = read(r._id, r.data.buffer);
      return { at: e.at, doc: e.doc, action: e.action, actor: e.actor, unread: !seen || seen.at < e.at };
    });
  }
  api('get', '/audit-logs', events, admin);
  api('get', '/notifications', events);
  api('post', '/notifications/read', async (s, req) => {
    await s.reads.updateOne({ _id: ref(req) }, { $set: { at: now() } }, { upsert: true });
    return { ok: true };
  });
  r.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.safe
      ? err.status
      : err.code === 11000
        ? 409
        : err.type === 'entity.too.large'
          ? 413
          : err.type === 'entity.parse.failed'
            ? 400
            : 503;
    res.status(status).json({
      message: err.safe
        ? err.message
        : status === 409
          ? 'Already processed. Refresh.'
          : 'Signing request unavailable',
    });
  });
  return r;
}
module.exports = { router, staff };
