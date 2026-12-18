const test = require('node:test'),
  assert = require('node:assert/strict');
const crypto = require('node:crypto'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const mongoose = require('mongoose'),
  express = require('express');
const { router, staff } = require('../esign/routes');
const { connectStore, hash, id } = require('../esign/store');
const { tick } = require('../esign/worker');
const pdf = require('../esign/pdf');
const { PDFDocument, degrees } = require('pdf-lib');
const { getDisplayedPageGeometry } = require('../esign/vendor/services/pdf-page-geometry');
test('access requires enabled Admin or Finance', () => {
  for (const designation of ['Admin', 'Finance', 'Manager', 'Mentor', 'Recruiter', undefined]) {
    for (const isDisabled of [true, false]) {
      let allowed = false;
      staff(
        { user: { designation, isDisabled } },
        { sendStatus: (n) => assert.equal(n, 403) },
        () => (allowed = true),
      );
      assert.equal(allowed, !isDisabled && ['Admin', 'Finance'].includes(designation));
    }
  }
});
test('PDF geometry and validation', async () => {
  const pdfDoc = await PDFDocument.create();
  for (const angle of [0, 90, 180, 270]) {
    const page = pdfDoc.addPage([300, 600]);
    page.setRotation(degrees(angle));
    page.setCropBox(10, 20, 260, 550);
    assert.equal(getDisplayedPageGeometry(page).widthPt, angle % 180 ? 550 : 260);
  }
  assert.equal((await pdf.inspect(Buffer.from(await pdfDoc.save()))).getPageCount(), 4);
  await assert.rejects(pdf.inspect(Buffer.from('x')));
  assert.throws(() => pdf.merge('{{salary}}', {}));
  assert.throws(() =>
    pdf.fields(
      [{ id: 'x', owner: 0, type: 'Signature', page: 0, x: 0.99, y: 0, w: 0.3, h: 0.3 }],
      [{}],
      pdfDoc,
    ),
  );
});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
test(
  'isolated replica set: issue, OTP, replay, PDF seal, evidence, verification and cancellation',
  { skip: !process.env.TEST_MONGOD, timeout: 240000 },
  async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-esign-'));
    const openssl = process.env.ESIGN_OPENSSL || 'openssl';
    process.env.ESIGN_DATA_KEY = crypto.randomBytes(32).toString('base64');
    process.env.ESIGN_AUDIT_KEY = crypto.randomBytes(32).toString('base64');
    process.env.ESIGN_P12_PATH = path.join(tmp, 'synthetic.p12');
    process.env.ESIGN_P12_PASSWORD = 'synthetic';
    for (const args of [
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-noenc',
        '-keyout',
        'key.pem',
        '-out',
        'cert.pem',
        '-days',
        '1',
        '-subj',
        '/CN=Synthetic',
      ],
      [
        'pkcs12',
        '-export',
        '-in',
        'cert.pem',
        '-inkey',
        'key.pem',
        '-out',
        'synthetic.p12',
        '-passout',
        'pass:synthetic',
      ],
    ]) {
      execFileSync(openssl, args, { cwd: tmp, stdio: 'pipe', windowsHide: true });
    }
    pdf.identity();
    const port = 30000 + crypto.randomInt(15000),
      host = '127.0.0.1:' + port;
    const child = spawn(
      process.env.TEST_MONGOD,
      [
        '--dbpath',
        tmp,
        '--replSet',
        'sandbox',
        '--port',
        String(port),
        '--bind_ip',
        '127.0.0.1',
        '--logpath',
        path.join(tmp, 'test.log'),
      ],
      { windowsHide: true, stdio: 'ignore' },
    );
    let db, server, sourcing;
    t.after(async () => {
      server?.close();
      await sourcing?.close();
      await db?.close();
      if (child.exitCode === null && child.signalCode === null) {
        const closed = new Promise((resolve) => child.once('close', resolve));
        child.kill();
        await closed;
      }
      const resolved = fs.realpathSync(tmp);
      if (
        path.dirname(resolved) === fs.realpathSync(os.tmpdir()) &&
        /^jt-esign-[a-zA-Z0-9]{6}$/.test(path.basename(resolved))
      ) {
        await fs.promises.rm(resolved, { recursive: true, maxRetries: 3 });
      }
    });
    const uri = 'mongodb://' + host + '/test_esign?directConnection=true';
    db = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 20000 }).asPromise();
    await db.db.admin().command({ replSetInitiate: { _id: 'sandbox', members: [{ _id: 0, host }] } });
    while (!(await db.db.command({ hello: 1 })).isWritablePrimary) await pause(300);
    process.env.MONGO_URI = 'mongodb://127.0.0.1:1/primary_not_running';
    process.env.SOURCING_MONGO_URI = uri.replace('/test_esign', '/test_sourcing');
    process.env.ESIGN_DB_NAME = 'test_esign';
    const secondary = require('../config/secondary');
    sourcing = secondary.connect();

    const signing = secondary.signing();
    const s = await connectStore(signing);
    assert.equal(signing.name, 'test_esign');
    assert.equal(sourcing.name, 'test_sourcing');
    assert.equal(sourcing.getClient(), signing.getClient());
    assert.equal((await sourcing.db.listCollections().toArray()).length, 0);
    process.env.ESIGN_DB_NAME = 'test_sourcing';
    assert.throws(() => secondary.signing());
    process.env.ESIGN_DB_NAME = 'test_esign';
    const app = express();
    app.use(
      '/api/esign',
      router({
        store: s,
        auth: (req, res, next) => {
          if (!req.get('role')) return res.sendStatus(401);
          req.user = {
            _id: 'user',
            name: 'Synthetic',
            email: 'test@example.invalid',
            designation: req.get('role'),
          };
          next();
        },
      }),
    );
    if (process.env.TEST_ESIGN_BROWSER) require('./esign.browser').serve(app);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    async function call(route, method = 'GET', body, status = 200, role = 'Admin', match = '') {
      const result = await fetch('http://127.0.0.1:' + server.address().port + '/api/esign/' + route, {
        method,
        headers: {
          role,
          'Content-Type': 'application/json',
          'Idempotency-Key': id(),
          'If-Match': String(match),
        },
        body: JSON.stringify(body),
      });
      const data = result.headers.get('content-type')?.includes('application/pdf')
        ? Buffer.from(await result.arrayBuffer())
        : await result.text();
      assert.equal(
        result.status,
        status,
        route + ' ' + (result.status !== status ? String(data).slice(0, 100) : ''),
      );
      return status !== 200 || Buffer.isBuffer(data) ? data : JSON.parse(data);
    }
    await call('documents', 'GET', undefined, 401, '');
    await call('documents', 'GET', undefined, 403, 'Recruiter');
    await call('settings', 'GET', undefined, 403, 'Finance');
    await call('documents', 'GET', undefined, 200, 'Finance');
    await call('settings', 'PATCH', {
      ...(await call('settings')),
      retention: 'Review annually',
      consent: 'I consent to electronic signing and intend to sign this document.',
    });
    const signers = ['First', 'Second'].map((name, i) => ({
      name,
      email: name.toLowerCase() + '@example.invalid',
      signingStep: i + 1,
    }));
    const fields = signers.map((_, owner) => ({
      owner,
      id: 's' + owner,
      page: 0,
      x: 0.2,
      y: 0.4 + owner * 0.2,
      w: 0.33,
      h: 0.1,
      type: 'Signature',
    }));
    const input = {
      title: 'Synthetic',
      type: 'Agreement',
      signers,
      fields,
      content: 'Hello {{name}}',
      values: { name: 'Test' },
    };
    const upload = await call('documents', 'POST', { type: 'Offer', title: 'Upload test' });
    for (const [bytes, status] of [
      [Buffer.from('invalid'), 400],
      [await pdf.render('Test PDF'), 200],
    ]) {
      const res = await fetch(
        'http://127.0.0.1:' + server.address().port + '/api/esign/documents/' + upload.id + '/upload',
        {
          method: 'POST',
          headers: { role: 'Admin', 'Content-Type': 'application/pdf', 'If-Match': '1' },
          body: bytes,
        },
      );
      assert.equal(res.status, status);
    }
    const d = await call('documents', 'POST', input);
    const route = 'documents/' + d.id;
    await call(route + '/send', 'POST', { confirm: true, digest: d.digest }, 200, 'Finance', 1);
    await call(route + '/send', 'POST', { confirm: true, digest: d.digest }, 409, 'Admin', 1);
    const messages = [];
    const send = async (key, to, subject, body) => {
      messages.push(body);
      return key;
    };
    for (let i = 0; i < 2; i++) {
      await tick(s, send);
      const link = messages.pop().match(/#([\w-]+)/)[1];
      await call('public/pdf', 'POST', { link }, 403);
      if (process.env.TEST_ESIGN_BROWSER) {
        await require('./esign.browser').exercise({ server, s, link, send, messages, index: i, tick });
        continue;
      }
      await call('public/request-otp', 'POST', { link });
      await call('public/request-otp', 'POST', { link }, 429);
      await tick(s, send);
      const code = messages.pop().match(/\d{6}/)[0];
      await call('public/verify-otp', 'POST', { link, code: 'invalid' }, 403);
      const auth = await call('public/verify-otp', 'POST', { link, code });
      assert.equal(auth.fields.length, 1);
      const session = { link, session: auth.session, digest: auth.digest };
      assert.equal(hash(await call('public/pdf', 'POST', session)), d.digest);
      await call('public/consent', 'POST', { ...session, accept: true });
      await call('public/complete', 'POST', { ...session, intent: true, answers: {} }, 400);
      const response = {
        ...session,
        intent: true,
        answers: {
          ['s' + i]: i
            ? [
                [0, 0.1, 1],
                [0.5, 0.8, 0],
                [0.8, 0.6, 0],
              ]
            : 'First',
        },
      };
      await call('public/complete', 'POST', response);
      await call('public/complete', 'POST', response, 403);
    }
    await tick(s, send);
    const final = await call(route);
    assert.equal(final.status, 'Completed');
    const signed = await call(route + '/signed');
    assert.equal(hash(signed), final.finalHash);
    assert.ok((await call(route + '/certificate')).length > 1000);
    const verify = { reference: final.reference, digest: hash(signed) };
    assert.equal((await call('public/verify', 'POST', verify)).valid, true);
    signed[10] ^= 1;
    assert.equal((await call('public/verify', 'POST', { ...verify, digest: hash(signed) })).valid, false);
    assert.throws(() => pdf.verifySeal(signed, fs.readFileSync(path.join(tmp, 'cert.pem'))));
    const copy = await call(route + '/duplicate', 'POST', {}, 200, 'Admin', final.version);
    await call('documents/' + copy.id + '/cancel', 'POST', {}, 403, 'Finance', copy.version);
    await call('documents/' + copy.id + '/cancel', 'POST', {}, 200, 'Admin', copy.version);
    const parallel = await call('documents', 'POST', {
      ...input,
      signers: signers.map((a) => ({ ...a, signingStep: 1 })),
    });
    const url = 'documents/' + parallel.id;
    await call(url + '/send', 'POST', { confirm: true, digest: parallel.digest }, 200, 'Admin', 1);
    assert.equal(await s.jobs.countDocuments({ doc: parallel.id, kind: 'invite' }), 2);
    await Promise.all([tick(s, send), tick(s, send)]);
    const delivered = await call(url);
    assert.equal(delivered.signers.filter((a) => a.invitationSent).length, 2);
    await call(url + '/remind', 'POST', { email: signers[0].email }, 409, 'Finance', delivered.version);
    const queued = await s.jobs.findOne({ doc: parallel.id, kind: 'reminder' });
    assert.ok(queued);
    // A crash after lease acquisition leaves a recoverable job, not a second invitation.
    await s.jobs.updateOne({ _id: queued._id }, { $set: { state: 'running', due: new Date(0) } });
    await tick(s, send);
    assert.equal((await s.jobs.findOne({ _id: queued._id })).state, 'cancelled');
    const revoked = messages.pop().match(/#([\w-]+)/)[1];
    await call(url + '/cancel', 'POST', {}, 200, 'Admin', delivered.version);
    await call('public/request-otp', 'POST', { link: revoked }, 403);
    assert.equal(await s.jobs.countDocuments({ doc: parallel.id, state: 'queued' }), 0);
    const cfg = await call('settings');
    await call('settings', 'PATCH', { ...cfg, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: 0, end: 24 });
    const scheduled = await call('documents', 'POST', input);
    const scheduledUrl = 'documents/' + scheduled.id;
    await call(scheduledUrl + '/send', 'POST', { confirm: true, digest: scheduled.digest }, 200, 'Admin', 1);
    await tick(s, send);
    const countBefore = messages.length;
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 25 * 3600000 });
    await Promise.all([tick(s, send), tick(s, send)]);
    assert.equal(messages.length, countBefore + 1);
    const reminded = await call(scheduledUrl);
    assert.ok(reminded.lastReminder);
    t.mock.timers.reset();
    await call(scheduledUrl + '/cancel', 'POST', {}, 200, 'Admin', reminded.version);
    const expired = await call('documents', 'POST', input);
    await call(
      'documents/' + expired.id + '/send',
      'POST',
      { confirm: true, digest: expired.digest },
      200,
      'Admin',
      1,
    );
    const clock = Date.now;
    t.mock.timers.enable({ apis: ['Date'], now: clock() + 20 * 86400000 });
    await tick(s, send);
    t.mock.timers.reset();
    assert.equal((await call('documents/' + expired.id)).status, 'Expired');
    await s.events.updateOne({ doc: d.id, seq: 1 }, { $set: { proof: 'bad' } });
    await call(route + '/events', 'GET', undefined, 409);
  },
);
