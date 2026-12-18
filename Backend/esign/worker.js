const { commit, load, settings, check, read, mac, now, id } = require('./store');
const { active, linkActive, end, complete } = require('./workflow');
function configured() {
  const base = process.env.ESIGN_PUBLIC_BASE_URL;
  check(
    /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base) && process.env.ESIGN_RESEND_KEY && process.env.ESIGN_FROM,
    'Configure the dedicated mailbox and HTTPS origin',
    503,
  );
}
async function deliver(key, to, subject, text) {
  configured();
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: 'Bearer ' + process.env.ESIGN_RESEND_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify({ from: process.env.ESIGN_FROM, to: [to], subject, text }),
  });
  if (!response.ok) throw Error('Email submission failed');
  return (await response.json()).id;
}
function working(config) {
  const day = new Date().toLocaleString('en-US', {
    timeZone: process.env.ESIGN_TIMEZONE || 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const n = Number(day.match(/\d+/)?.[0]);
  return (
    config.daysOfWeek.includes(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(day.slice(0, 3))) &&
    n >= config.start &&
    n < config.end
  );
}
async function tick(s, send = deliver) {
  const config = await settings(s);
  if (!config.enabled) return;
  const expired = await s.documents.findOne({ status: { $in: active }, expires: { $lte: now() } });
  if (expired)
    await s.tx(async (t) => {
      const d = await load(s, expired._id, t);
      if (active.includes(d.status) && d.expires <= now()) {
        await end(s, t, d, 'Expired');
        await commit(s, t, d, 'Expired', 'system', '');
      }
    });
  const owner = id(),
    lease = new Date(Date.now() + 120000);
  const job = await s.jobs.findOneAndUpdate(
    { state: { $in: ['queued', 'running'] }, due: { $lte: new Date() } },
    { $set: { owner, due: lease, state: 'running' }, $inc: { attempts: 1 } },
    { sort: { due: 1 }, returnDocument: 'after' },
  );
  if (!job) return false;
  const filter = { _id: job._id, owner, state: 'running' };
  const stop = (state, t) =>
    s.jobs.updateOne(filter, { $set: { state }, $unset: { data: 1 } }, { session: t });
  try {
    const d = await load(s, job.doc);
    let provider;
    if (job.kind !== 'finish') {
      const a = d.signers.find((x) => x.email === job.recipient);
      const info = read(JSON.stringify([job._id, job.doc, job.kind, job.recipient]), job.data.buffer);
      if (!linkActive(d, a)) return stop('cancelled');
      const otp = job.kind === 'otp',
        reminder = ['manual', 'reminder'].includes(job.kind);
      if (otp && (a.otpEnd < Date.now() || a.otp !== mac(a.link + info.value))) return stop('cancelled');
      if (reminder) {
        if (
          !a.invitationSent ||
          a.reminders >= 8 ||
          Date.now() - Date.parse(a.reminded || a.invitationSent) < 3600000
        )
          return stop('cancelled');
        if (job.kind === 'reminder' && !working(config)) {
          await s.jobs.updateOne(filter, {
            $set: { state: 'queued', due: new Date(Date.now() + 1800000) },
            $inc: { attempts: -1 },
          });
          return true;
        }
      }
      const subject = otp
        ? 'Jobs Territory verification code'
        : (reminder ? 'Reminder: ' : 'Signature requested: ') + d.title;
      const text = otp
        ? 'Your Jobs Territory code is ' + info.value + '. It expires in 10 minutes. Do not forward it.'
        : [
            'Hello ' + a.name + ',',
            d.title,
            'Sent by ' + d.sender,
            'Sign before ' + d.expires,
            process.env.ESIGN_PUBLIC_BASE_URL + '/sign#' + info.raw,
            'Contact ' + d.sender,
          ].join('\n\n');
      if (reminder) {
        // Automatic and manual jobs for one signer share a cooldown, even across workers.
        const key = mac('cooldown:' + d.id + ':' + a.email);
        try {
          await s.limits.updateOne(
            { _id: key, $or: [{ job: job._id }, { until: { $lte: new Date() } }] },
            { $set: { job: job._id, until: new Date(Date.now() + 3600000) } },
            { upsert: true },
          );
        } catch (error) {
          if (error.code === 11000) return stop('cancelled');
          throw error;
        }
      }
      const latest = await load(s, job.doc);
      const recipient = latest.signers.find((item) => item.email === a.email);
      if (!linkActive(latest, recipient) || recipient.link !== a.link || (otp && recipient.otp !== a.otp))
        return stop('cancelled');
      provider = await send(job._id, a.email, subject, text);
    }
    await s.tx(async (t) => {
      if (!(await s.jobs.findOne(filter, { session: t }))) return;
      const current = await load(s, job.doc, t);
      if (job.kind === 'finish') {
        if (current.status !== 'Finalizing') return stop('cancelled', t);
        current.completed = now();
        await complete(s, t, current);
      } else {
        const a = current.signers.find((x) => x.email === job.recipient);
        if (job.kind === 'invite') a.invitationSent = now();
        if (['manual', 'reminder'].includes(job.kind)) {
          a.reminders++;
          a.reminded = now();
          current.lastReminder = a.reminded;
        }
      }
      await s.jobs.updateOne(
        filter,
        { $set: { state: 'done', provider: provider || '', finished: now() }, $unset: { data: 1 } },
        { session: t },
      );
      await commit(
        s,
        t,
        current,
        job.kind === 'finish' ? 'Completed' : job.kind + ' accepted by provider for ' + job.recipient,
        'system',
        '',
      );
    });
  } catch (error) {
    if (send !== deliver) throw error;
    if (job.attempts < 5)
      await s.jobs.updateOne(filter, {
        $set: { state: 'queued', due: new Date(Date.now() + 15000 * 2 ** job.attempts) },
      });
    else
      await s.tx(async (t) => {
        if (!(await s.jobs.findOne(filter, { session: t }))) return;
        const d = await load(s, job.doc, t);
        if (job.kind === 'finish' && d.status === 'Finalizing') d.status = 'Failed';
        d.attention = true;
        await stop('failed', t);
        await commit(s, t, d, job.kind + ' failed', 'system', '');
      });
  }
  return true;
}
function start(s) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (let i = 0; i < 10 && (await tick(s)); i++) {}
      await s.settings.updateOne({ _id: 'heartbeat' }, { $set: { at: now() } }, { upsert: true });
    } catch {
      console.error('E-sign worker unavailable');
    } finally {
      busy = false;
    }
  }, 5000);
  timer.unref();
}
module.exports = { start, tick, configured };
