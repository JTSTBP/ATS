import { useEffect, useRef, useState } from 'react';
import logo from '../images/logo.png';
import { request, digest, type Field } from './api';
import Paper from './Paper';
import './sign.css';
type Review = {
  session: string;
  title: string;
  sender: string;
  consent: string;
  fields: Field[];
  digest: string;
  name: string;
  email: string;
  expires: string;
};
type Point = [number, number, number];
function Draw({ save }: { save: (v: Point[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null),
    points = useRef<Point[]>([]);
  function move(e: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    const el = e.currentTarget,
      r = el.getBoundingClientRect();
    if (!start && !el.hasPointerCapture(e.pointerId)) return;
    if (start) el.setPointerCapture(e.pointerId);
    if (points.current.length >= 1500) return;
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const c = el.getContext('2d')!;
    c.lineWidth = 3;
    if (start) {
      c.beginPath();
      c.moveTo(x * 600, y * 160);
    } else {
      c.lineTo(x * 600, y * 160);
      c.stroke();
    }
    points.current.push([x, y, start ? 1 : 0]);
  }
  return (
    <>
      <canvas
        aria-label="Draw your signature"
        ref={ref}
        width={600}
        height={160}
        className="es-draw"
        onPointerDown={(e) => move(e, true)}
        onPointerMove={(e) => move(e, false)}
        onLostPointerCapture={() => save([...points.current])}
      />
      <button
        onClick={() => {
          ref.current?.getContext('2d')?.clearRect(0, 0, 600, 160);
          points.current = [];
          save([]);
        }}
      >
        Clear drawing
      </button>
    </>
  );
}
export default function Public({ link }: { link: string }) {
  const [review, set] = useState<Review>(),
    [file, pdf] = useState<Blob>(),
    [answers, fill] = useState<Record<string, unknown>>({});
  const [draw, toggle] = useState<Record<string, boolean>>({});
  const [code, enter] = useState(''),
    [sent, sentCode] = useState(false),
    [accept, consent] = useState(false);
  const [message, show] = useState(''),
    [error, fail] = useState(''),
    [busy, lock] = useState(false);
  const [reference, edit] = useState(''),
    [checkFile, choose] = useState<File>();
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => {
      set(undefined);
      pdf(undefined);
      fill({});
      show('Session expired. Reopen your original invitation.');
    }, 900000);
    return () => clearTimeout(timer);
  }, [review]);
  async function run(fn: () => Promise<void>) {
    fail('');
    lock(true);
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const send = () =>
    run(async () => {
      await request('public/request-otp', { link });
      sentCode(true);
      enter('');
    });
  const verify = () =>
    run(async () => {
      const data = await request<Review>('public/verify-otp', { link, code });
      const bytes = await request<Blob>('public/pdf', { link, session: data.session });
      if ((await digest(bytes)) !== data.digest) throw Error('Document integrity check failed');
      set(data);
      pdf(bytes);
      enter('');
    });
  function complete(decline: boolean) {
    if (
      !review ||
      !window.confirm(
        decline ? 'Decline this entire signing request?' : 'Apply your signature to this version?',
      )
    )
      return;
    const auth = { link, session: review.session, digest: review.digest };
    void run(async () => {
      if (decline) await request('public/decline', auth);
      else {
        await request('public/consent', { ...auth, accept });
        await request('public/complete', { ...auth, answers, intent: true });
      }
      set(undefined);
      pdf(undefined);
      fill({});
      show(decline ? 'Request declined.' : 'Your signature has been recorded. You can close this page.');
    });
  }
  function field(f: Field) {
    const put = (value: unknown) => fill((current) => ({ ...current, [f.id]: value }));
    if (!review) return null;
    if (f.type === 'Checkbox')
      return (
        <label>
          <input type="checkbox" onChange={(e) => put(e.target.checked)} />
          Checked
        </label>
      );
    const preset = (
      { 'Full name': review.name, Email: review.email, Date: 'Signing date (India)' } as Record<
        string,
        string
      >
    )[f.type];
    return (
      <>
        {['Signature', 'Initials'].includes(f.type) && (
          <button
            onClick={() => {
              toggle({ ...draw, [f.id]: !draw[f.id] });
              put('');
            }}
          >
            {draw[f.id] ? 'Type instead' : 'Draw instead'}
          </button>
        )}
        {draw[f.id] ? (
          <Draw save={put} />
        ) : (
          <input
            aria-label={f.type}
            readOnly={!!preset}
            maxLength={200}
            value={preset || String(answers[f.id] || '')}
            onChange={(e) => put(e.target.value)}
            placeholder={'Enter ' + f.type.toLowerCase()}
          />
        )}
      </>
    );
  }
  return (
    <main className="es es-public">
      <div className="es-bar">
        <img src={logo} width="54" alt="Jobs Territory" />
        <strong>Jobs Territory · E-Signature</strong>
      </div>
      {location.pathname === '/verify' ? (
        <section className="es-card es-small">
          <h1>Verify a signed PDF</h1>
          <label>
            Verification reference
            <input
              value={reference}
              onChange={(e) => {
                edit(e.target.value);
                show('');
              }}
            />
          </label>
          <label>
            Signed document
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                show('');
              }}
            />
          </label>
          <p>Only the file hash and reference leave your browser.</p>
          <button
            className="es-primary"
            disabled={busy || !reference || !checkFile}
            onClick={() =>
              run(async () => {
                const result = await request<{ valid: boolean }>('public/verify', {
                  reference: reference.trim(),
                  digest: await digest(checkFile!),
                });
                show(result.valid ? 'File matches the sealed record.' : 'No matching signed document.');
              })
            }
          >
            Verify integrity
          </button>
        </section>
      ) : !message && !review ? (
        <section className="es-card es-small">
          <h1>Verify your email</h1>
          <p>
            Request a six-digit code at the email address on your invitation. The code expires in ten minutes.
          </p>
          {sent && (
            <label>
              Verification code
              <input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => enter(e.target.value)}
              />
            </label>
          )}
          <div className="es-bar">
            {sent && (
              <button className="es-primary" disabled={busy || code.length !== 6} onClick={verify}>
                Review document
              </button>
            )}
            <button className={sent ? '' : 'es-primary'} disabled={!link || busy} onClick={send}>
              {sent ? 'Send new code' : 'Send verification code'}
            </button>
          </div>
          {!link && <p>Open the link in your invitation to continue.</p>}
        </section>
      ) : review && file ? (
        <section className="es-review">
          <article>
            <h1>{review.title}</h1>
            <p>
              From {review.sender} · Due {new Date(review.expires).toLocaleString()}
            </p>
            <Paper
              blob={file}
              fields={review.fields}
              focus={(id) => document.getElementById('field-' + id)?.scrollIntoView({ block: 'center' })}
            />
          </article>
          <aside className="es-card">
            <h2>Your fields</h2>
            <p>Review all pages. Required fields are marked *.</p>
            {review.fields.map((f) => (
              <div className="es-entry" key={f.id} id={'field-' + f.id}>
                <strong>
                  {f.type}
                  {f.required ? ' *' : ''} · Page {f.page + 1}
                </strong>
                {field(f)}
              </div>
            ))}
            <p>
              Jobs Territory records your identity, IP address, consent, timestamps and signature for the
              document audit trail. Contact the sender about retention or privacy.
            </p>
            <label>
              <input type="checkbox" checked={accept} onChange={(e) => consent(e.target.checked)} />
              {review.consent}
            </label>
            <div className="es-bar">
              <button className="es-primary" disabled={busy || !accept} onClick={() => complete(false)}>
                Sign document
              </button>
              <button disabled={busy} onClick={() => complete(true)}>
                Decline
              </button>
            </div>
          </aside>
        </section>
      ) : null}
      {message && (
        <p role="status" className="es-card">
          {message}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
