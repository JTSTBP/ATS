import { useState, useEffect } from 'react';
import { request, digest, type Person, type Field, type Doc, type Party, type Template } from './api';
import Paper from './Paper';
const fields = {
  Offer:
    'candidate_name candidate_email mobile employee_id designation department employment_type reporting_manager work_location joining_date annual_ctc monthly_salary salary_components probation_period notice_period working_days working_hours offer_validity employment_terms authorized_signatory',
  Agreement:
    'client_name client_address billing_address client_gst contact_person contact_designation contact_email contact_number recruitment_fee flat_fee payment_terms agreement_date agreement_expiry replacement_period invoice_timeline service_scope refund_terms confidentiality termination jurisdiction additional_clauses client_signatory authorized_signatory',
};
const steps = ['Type', 'Recipient', 'Source', 'Details', 'Signers', 'Fields', 'Expiry', 'Review'];
const blank = (n: number): Person => ({ name: '', email: '', signingStep: n, company: false });
const title = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export default function Prepare({
  initial,
  type,
  templates,
  close,
}: {
  initial?: Doc;
  type: string;
  templates: Template[];
  close: (doc?: Doc) => void;
}) {
  const [step, go] = useState(initial ? 3 : 0),
    [doc, setDoc] = useState(initial);
  const [kind, setKind] = useState(initial?.type || type);
  const [name, rename] = useState(initial?.title || '');
  const [lookup, choose] = useState('manual'),
    [q, query] = useState(''),
    [results, found] = useState<Party[]>([]);
  const [party, link] = useState(initial?.party);
  const [values, valuesTo] = useState<Record<string, string>>(
    initial?.values || { company_name: 'Jobs Territory' },
  );
  const [people, assign] = useState<Person[]>(initial?.signers.length ? initial.signers : [blank(1)]);
  const [content, write] = useState(initial?.content || ''),
    [upload, pick] = useState<File>(),
    [template, setTemplateId] = useState('');
  const [boxes, place] = useState<Field[]>(initial?.fields || []);
  const [blob, preview] = useState<Blob>(),
    [expires, expire] = useState(initial?.expires || '');
  const [error, fail] = useState(''),
    [busy, lock] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const keys = (kind === 'Offer' ? fields.Offer : fields.Agreement).split(' ').concat('company_name');
  useEffect(() => {
    if (q.trim().length < 2 || lookup === 'manual') {
      found([]);
      return;
    }
    let current = true;
    const timer = setTimeout(
      () =>
        request<Party[]>('contacts?' + new URLSearchParams({ kind: lookup, q }))
          .then((rows) => {
            if (current) found(rows);
          })
          .catch((e) => fail(e.message)),
      300,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [lookup, q]);
  function select(p: Party) {
    link({ id: p.id, kind: p.kind });
    assign([{ ...blank(1), name: p.name || '', email: p.email || '' }]);
    valuesTo({
      company_name: 'Jobs Territory',
      candidate_name: p.name || '',
      candidate_email: p.email || '',
      mobile: p.phone || '',
      client_name: p.company || '',
      client_address: p.address || '',
      client_gst: p.gst || '',
      billing_address: p.billing || '',
      contact_person: p.name || '',
      contact_email: p.email || '',
      contact_number: p.phone || '',
      recruitment_fee: String(p.percentage ?? ''),
      flat_fee: String(p.fee ?? ''),
      department: p.department || '',
      designation: p.designation || '',
      joining_date: p.joining?.slice(0, 10) || '',
    });
    query('');
    found([]);
  }
  async function run(task: () => Promise<void>) {
    lock(true);
    fail('');
    try {
      await task();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function save() {
    if (!name.trim()) throw Error('Enter a title in Type.');
    if (people.some((p) => !p.name && !p.email) && boxes.length)
      throw Error('Remove empty signer rows before saving placed fields.');
    const data = {
      type: kind,
      title: name,
      party: party || null,
      values,
      signers: people.filter((p) => p.name || p.email),
      ...(expires ? { expires } : {}),
      ...(template && !doc ? { template } : { content: upload ? undefined : content, fields: boxes }),
    };
    let next = doc
      ? await request<Doc>('documents/' + doc.id, data, 'PATCH', doc.version)
      : await request<Doc>('documents', data, 'POST', undefined, key);
    setDoc(next);
    if (upload) {
      next = await request<Doc>('documents/' + next.id + '/upload', upload, 'POST', next.version);
      setDoc(next);
      pick(undefined);
    }
    place(next.fields);
    expire(next.expires);
    write(next.content);
    setTemplateId('');
    if (next.digest) {
      const bytes = await request<Blob>('documents/' + next.id + '/original');
      if ((await digest(bytes)) !== next.digest) throw Error('Integrity check failed');
      preview(bytes);
    }
    return next;
  }
  function next() {
    void run(async () => {
      if (step === 0 && !name.trim()) throw Error('Enter a document title.');
      if (step === 4) {
        if (!people.every((p) => p.email && p.name)) throw Error('Add each signer’s name and email.');
        const d = await save();
        if (!d.digest) throw Error('Choose a template, PDF or document text first.');
      }
      if (step === 6) await save();
      if (step === 7 && doc) {
        if (!confirm('Send this version to the listed signers?')) return;
        close(
          await request<Doc>(
            'documents/' + doc.id + '/send',
            { confirm: true, digest: doc.digest },
            'POST',
            doc.version,
          ),
        );
        return;
      }
      go(step + 1);
    });
  }
  function person(i: number, patch: Partial<Person>) {
    assign(people.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  }
  return (
    <article className="es-card">
      <div className="es-bar">
        <h2>{name || 'New document'}</h2>
        <span>{doc?.number}</span>
        <button
          disabled={busy}
          onClick={() => {
            if (confirm('Leave this editor? Unsaved edits will be lost.')) close();
          }}
        >
          Close
        </button>
      </div>
      <div className="es-steps">
        {steps.map((label, i) => (
          <button
            key={label}
            disabled={busy || i > step}
            aria-current={step === i ? 'step' : undefined}
            onClick={() => go(i)}
          >
            {i + 1}. {label}
          </button>
        ))}
      </div>
      {step === 0 && (
        <div className="es-grid">
          <label>
            Document type
            <select
              value={kind}
              disabled={!!doc}
              onChange={(e) => {
                setKind(e.target.value);
                link(undefined);
                choose('manual');
                setTemplateId('');
                assign([blank(1)]);
                valuesTo({ company_name: 'Jobs Territory' });
              }}
            >
              <option value="Offer">Offer letter</option>
              <option value="Agreement">Client agreement</option>
            </select>
          </label>
          <label>
            Document title
            <input value={name} maxLength={180} onChange={(e) => rename(e.target.value)} />
          </label>
        </div>
      )}
      {step === 1 && (
        <>
          <div className="es-bar">
            <select
              aria-label="Recipient source"
              value={lookup}
              onChange={(e) => {
                choose(e.target.value);
                query('');
                link(undefined);
              }}
            >
              <option value="manual">Enter manually</option>
              {kind === 'Offer' ? (
                <>
                  <option value="candidate">Candidate</option>
                  <option value="employee">Employee</option>
                </>
              ) : (
                <option value="client">Client</option>
              )}
            </select>
            {lookup !== 'manual' && (
              <input
                aria-label="Find recipient"
                placeholder="Search by name or email"
                value={q}
                onChange={(e) => query(e.target.value)}
              />
            )}
          </div>
          {results.map((p) => (
            <button key={p.id} onClick={() => select(p)}>
              {p.company || p.name} · {p.email}
            </button>
          ))}
          <div className="es-grid">
            <label>
              Recipient name
              <input value={people[0]?.name || ''} onChange={(e) => person(0, { name: e.target.value })} />
            </label>
            <label>
              Email
              <input
                type="email"
                value={people[0]?.email || ''}
                onChange={(e) => person(0, { email: e.target.value })}
              />
            </label>
          </div>
          {party && (
            <small>
              Linked {party.kind} · {party.id}
            </small>
          )}
        </>
      )}
      {step === 2 && (
        <>
          {!doc && (
            <label>
              Reusable template
              <select
                value={template}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  pick(undefined);
                }}
              >
                <option value="">Choose a template or provide your own source</option>
                {templates
                  .filter((t) => t.type === kind)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} · v{t.version}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!template && (
            <>
              <label>
                Flat PDF · up to 6 MB
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => {
                    pick(e.target.files?.[0]);
                    write('');
                    place([]);
                  }}
                />
              </label>
              {upload ? (
                <p>{upload.name}</p>
              ) : (
                <label>
                  Or write document text with placeholders
                  <textarea
                    rows={10}
                    value={content}
                    onChange={(e) => write(e.target.value)}
                    placeholder="Enter approved text. Use the fields below to insert placeholders."
                  />
                </label>
              )}
              {!upload && (
                <div className="es-bar">
                  {keys.map((k) => (
                    <button key={k} onClick={() => write(content + ' {{' + k + '}}')}>
                      {title(k)}
                    </button>
                  ))}
                </div>
              )}
              {doc?.digest && !upload && !content && <p>Current PDF retained unless replaced.</p>}
            </>
          )}
        </>
      )}
      {step === 3 && (
        <>
          <p>Review the snapshot. Changes here only affect this document.</p>
          <div className="es-grid">
            {keys.map((k) => (
              <label key={k}>
                {title(k)}
                <input
                  value={values[k] || ''}
                  onChange={(e) => valuesTo({ ...values, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </>
      )}
      {step === 4 && (
        <>
          <p>Use the same step for parallel signing. Later steps wait for all earlier signatures.</p>
          {people.map((p, i) => (
            <div key={i} className="es-bar">
              <label>
                Signer {i + 1}
                <input value={p.name} onChange={(e) => person(i, { name: e.target.value })} />
              </label>
              <label>
                Email
                <input type="email" value={p.email} onChange={(e) => person(i, { email: e.target.value })} />
              </label>
              <label>
                Step
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={p.signingStep}
                  onChange={(e) => person(i, { signingStep: +e.target.value })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.company}
                  onChange={(e) => person(i, { company: e.target.checked })}
                />
                Company signer
              </label>
              {people.length > 1 && (
                <button
                  onClick={() => {
                    assign(people.filter((_, n) => n !== i));
                    place(
                      boxes
                        .filter((f) => f.owner !== i)
                        .map((f) => ({ ...f, owner: f.owner > i ? f.owner - 1 : f.owner })),
                    );
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          <button onClick={() => assign([...people, blank(people[people.length - 1].signingStep + 1)])}>
            + Add signer
          </button>
        </>
      )}
      {step === 5 && blob && (
        <>
          <p>Place a required signature for every signer. Fields must not overlap.</p>
          <Paper blob={blob} fields={boxes} people={people} change={place} />
        </>
      )}
      {step === 6 && (
        <>
          <label>
            Signing deadline in your local time
            <input
              type="datetime-local"
              value={
                expires
                  ? new Date(Date.parse(expires) - new Date(expires).getTimezoneOffset() * 60000)
                      .toISOString()
                      .slice(0, 16)
                  : ''
              }
              onChange={(e) => expire(e.target.value ? new Date(e.target.value).toISOString() : '')}
            />
          </label>
          <p>Reminders follow the administrator’s schedule and stop when signing ends.</p>
        </>
      )}
      {step === 7 && blob && (
        <>
          <p>Check every page and recipient before confirming. Sent documents cannot be edited.</p>
          {people.map((p) => (
            <div key={p.email}>
              {p.signingStep}. {p.name} · {p.email}
              {p.company ? ' · Company' : ''}
            </div>
          ))}
          <Paper blob={blob} fields={boxes} />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="es-bar es-footer">
        <button disabled={!step || busy} onClick={() => go(step - 1)}>
          Back
        </button>
        <button disabled={busy} onClick={() => run(async () => close(await save()))}>
          Save draft
        </button>
        <button className="es-primary" disabled={busy} onClick={next}>
          {busy ? 'Working…' : step === 7 ? 'Confirm and send' : 'Continue'}
        </button>
      </div>
    </article>
  );
}
