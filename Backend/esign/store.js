const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { issueOpaqueToken, hashOpaqueToken: hash } = require('./vendor/services/opaque-tokens');
const id = () => crypto.randomUUID();
const token = () => issueOpaqueToken({ expiresInSeconds: 900 }).token;
const now = () => new Date().toISOString();
function check(condition, message = 'Invalid request', status = 400) {
  if (!condition) throw Object.assign(Error(message), { safe: true, status });
}
function secret(name) {
  const value = Buffer.from(process.env[name] || '', 'base64');
  check(value.length === 32, 'Signing keys unavailable', 503);
  return value;
}
const mac = (value) => crypto.createHmac('sha256', secret('ESIGN_AUDIT_KEY')).update(value).digest('hex');
function encrypt(label, input) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret('ESIGN_DATA_KEY'), iv);
  cipher.setAAD(Buffer.from(label));
  return Buffer.concat([iv, cipher.update(input), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(label, bytes) {
  const b = Buffer.from(bytes);
  const cipher = crypto.createDecipheriv('aes-256-gcm', secret('ESIGN_DATA_KEY'), b.subarray(0, 12));
  cipher.setAAD(Buffer.from(label));
  cipher.setAuthTag(b.subarray(-16));
  return Buffer.concat([cipher.update(b.subarray(12, -16)), cipher.final()]);
}
const seal = (label, obj) => encrypt(label, JSON.stringify(obj));
const read = (label, data) => JSON.parse(decrypt(label, data).toString());
const collections = {
  documents: [
    { number: 1 },
    { request: 1 },
    { status: 1, expires: 1 },
    { created: -1 },
    { party: 1, created: -1 },
    { links: 1 },
  ],
  files: [{ doc: 1 }],
  templates: [{ family: 1, version: -1 }],
  events: [{ doc: 1, seq: 1 }, { at: -1 }],
  jobs: [
    { state: 1, due: 1 },
    { doc: 1, kind: 1 },
  ],
  counters: [],
  settings: [],
  limits: [],
  reads: [],
  verifications: [],
};
async function connectStore(connection) {
  check(!secret('ESIGN_DATA_KEY').equals(secret('ESIGN_AUDIT_KEY')), 'Separate keys required', 503);
  const db = connection || require('../config/secondary').signing();
  check(db !== mongoose.connection, 'Secondary connection required', 503);
  if (!db.db)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Database unavailable')), 9000);
      db.once('connected', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  const hello = await db.db.command({ hello: 1 });
  check(hello.setName || hello.msg === 'isdbgrid', 'Transactions required', 503);
  const store = { db };
  for (const [name, indexes] of Object.entries(collections)) {
    const schema = new mongoose.Schema(
      { _id: String, data: Buffer },
      { strict: false, versionKey: false, autoIndex: false, autoCreate: false },
    );
    for (const index of indexes)
      schema.index(index, {
        unique: !!(index.number || index.request || index.seq || index.family),
        sparse: !!index.request,
      });
    if (name === 'limits') schema.index({ until: 1 }, { expireAfterSeconds: 0 });
    const model = db.models[name] || db.model(name, schema, 'esign_' + name);
    await model.createCollection();
    await model.createIndexes();
    store[name] = model.collection;
  }
  store.tx = (fn) =>
    db.transaction(fn, {
      readPreference: 'primary',
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    });
  return store;
}
async function limit(s, key, max, seconds) {
  const bucket = Math.floor(Date.now() / (seconds * 1000));
  const row = await s.limits.findOneAndUpdate(
    { _id: mac(key + ':' + bucket) },
    { $inc: { hits: 1 }, $setOnInsert: { until: new Date((bucket + 2) * seconds * 1000) } },
    { upsert: true, returnDocument: 'after' },
  );
  check(row.hits <= max, 'Please try again later', 429);
}
async function putFile(s, session, doc, bytes) {
  check(bytes.length > 0 && bytes.length < 12 * 1024 * 1024, 'PDF exceeds storage limit');
  const key = id(),
    digest = hash(bytes);
  await s.files.insertOne({ _id: key, doc, digest, data: encrypt(key, bytes) }, { session });
  return { key, digest };
}
async function file(s, ref, session) {
  check(ref?.key, 'File unavailable', 404);
  const row = await s.files.findOne({ _id: ref.key }, { session });
  check(row, 'File unavailable', 404);
  const bytes = decrypt(ref.key, row.data.buffer);
  check(hash(bytes) === ref.digest, 'Integrity check failed', 409);
  return bytes;
}
async function load(s, doc, session) {
  check(typeof doc === 'string');
  const row = await s.documents.findOne({ _id: doc }, { session });
  check(row, 'Document not found', 404);
  return read(row._id, row.data.buffer);
}
async function commit(s, session, d, action, actor, ip) {
  const seq = d.version + 1,
    at = now(),
    key = id();
  const event = {
    doc: d.id,
    seq,
    at,
    action,
    actor,
    ip,
    previous: d.head || '',
    status: d.status,
    source: d.original?.digest,
    final: d.signed?.digest,
  };
  d.head = mac(JSON.stringify(event));
  d.version = seq;
  await s.events.insertOne(
    { _id: key, doc: d.id, seq, at, proof: d.head, data: seal(key, event) },
    { session },
  );
  const record = {
    _id: d.id,
    number: d.number,
    request: d.request,
    party: d.party?.id || '',
    status: d.status,
    expires: d.expires,
    created: d.created,
    version: seq,
    links: d.signers.map((a) => a.link).filter(Boolean),
    data: seal(d.id, d),
  };
  if (seq === 1) await s.documents.insertOne(record, { session });
  else {
    const result = await s.documents.replaceOne({ _id: d.id, version: seq - 1 }, record, { session });
    check(result.matchedCount, 'Reload this document', 409);
  }
}
async function history(s, d, session) {
  const rows = await s.events.find({ doc: d.id }, { session }).sort({ seq: 1 }).toArray();
  let head = '';
  const items = rows.map((r, i) => {
    const e = read(r._id, r.data.buffer);
    check(
      e.doc === d.id && e.seq === i + 1 && e.previous === head && mac(JSON.stringify(e)) === r.proof,
      'Invalid activity history',
      409,
    );
    head = r.proof;
    return e;
  });
  check(head === d.head && items.length === d.version, 'Incomplete activity history', 409);
  return items;
}
async function queue(s, session, d, kind, recipient, context = {}, due = Date.now()) {
  const key = id();
  await s.jobs.insertOne(
    {
      _id: key,
      doc: d.id,
      kind,
      recipient,
      state: 'queued',
      attempts: 0,
      due: new Date(due),
      data: seal(JSON.stringify([key, d.id, kind, recipient]), context),
    },
    { session },
  );
}
const defaults = {
  company: 'Jobs Territory',
  contact: '',
  consent: '',
  authorized: [],
  days: 14,
  intervals: [24, 72, 168],
  financeCancel: false,
  retention: '',
  enabled: true,
  daysOfWeek: [1, 2, 3, 4, 5, 6],
  start: 9,
  end: 18,
};
async function settings(s, session) {
  const r = await s.settings.findOne({ _id: 'config' }, { session });
  return r ? read('config', r.data.buffer) : defaults;
}
module.exports = {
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
  mac,
  token,
  now,
  seal,
  read,
};
