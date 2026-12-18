import { useState } from 'react';
import { request, digest, type Template, type Doc } from './api';
import Paper from './Paper';
type Row = { values: Record<string, string>; key: string; doc?: Doc; error?: string; reviewed?: boolean };
export default function Bulk({ templates, done }: { templates: Template[]; done: () => void }) {
  const [rows, set] = useState<Row[]>([]),
    [template, pick] = useState(''),
    [busy, lock] = useState(false),
    [error, fail] = useState('');
  const [selected, view] = useState<{ row: Row; blob: Blob }>();
  async function importFile(file: File) {
    fail('');
    set([]);
    view(undefined);
    try {
      if (file.size > 500000 || !file.name.toLowerCase().endsWith('.csv'))
        throw Error('Choose a CSV under 500 KB');
      const x = await import('xlsx');
      const data = x.read(await file.text(), { type: 'string', raw: true, sheetRows: 52 });
      const records = x.utils.sheet_to_json<Record<string, string>>(data.Sheets[data.SheetNames[0]], {
        raw: false,
      });
      if (!records.length || records.length > 50) throw Error('Choose 1–50 rows');
      const emails = new Set<string>();
      const next = records.map((values) => {
        const email = values.candidate_email?.trim().toLowerCase();
        if (!values.candidate_name || !email || emails.has(email) || !/^\S+@\S+\.\S+$/.test(email))
          throw Error('Check names, duplicate rows and emails');
        emails.add(email);
        return { values, key: crypto.randomUUID() };
      });
      set(next);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  async function process(send: boolean) {
    if (send && !confirm('Send ' + rows.length + ' separate offers to the reviewed recipients?')) return;
    lock(true);
    const next = [...rows];
    for (const row of next) {
      if (row.doc?.status === 'Sent' || (!send && row.doc)) continue;
      try {
        const v = row.values;
        if (send && row.doc)
          row.doc = await request<Doc>(
            'documents/' + row.doc.id + '/send',
            { digest: row.doc.digest, confirm: true },
            'POST',
            row.doc.version,
          );
        else
          row.doc = await request<Doc>(
            'documents',
            {
              type: 'Offer',
              bulk: true,
              title: 'Offer - ' + v.candidate_name,
              values: v,
              template,
              signers: [{ name: v.candidate_name, email: v.candidate_email, signingStep: 1 }],
            },
            'POST',
            undefined,
            row.key,
          );
        row.error = '';
      } catch (e) {
        row.error = (e as Error).message;
      }
      set([...next]);
    }
    lock(false);
  }
  return (
    <section className="es-card">
      <h2>Bulk offers</h2>
      <p>
        Use a single-signer text template and a CSV with candidate_name, candidate_email and all template
        placeholders. Review each generated PDF before sending.
      </p>
      <div className="es-bar">
        <select
          aria-label="Offer template"
          disabled={busy || !!rows.length}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Choose template</option>
          {templates
            .filter((t) => t.type === 'Offer')
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} v{t.version}
              </option>
            ))}
        </select>
        <input
          type="file"
          accept=".csv"
          disabled={!template || busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
          }}
        />
        <button disabled={!rows.length || busy} onClick={() => process(false)}>
          Prepare drafts
        </button>
        <button disabled={busy} onClick={done}>
          Exit
        </button>
      </div>
      {rows.map((row) => (
        <div className="es-event" key={row.key}>
          <strong>{row.values.candidate_name}</strong>
          <span>{row.values.candidate_email}</span>
          <span>{row.error || row.doc?.status}</span>
          {row.doc && (
            <button
              disabled={busy}
              onClick={async () => {
                try {
                  const blob = await request<Blob>('documents/' + row.doc!.id + '/original');
                  if ((await digest(blob)) !== row.doc!.digest) throw Error('Integrity check failed');
                  view({ row, blob });
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              {row.reviewed ? 'Reviewed' : 'Review'}
            </button>
          )}
        </div>
      ))}
      {selected && (
        <>
          <h2>{selected.row.values.candidate_email}</h2>
          <Paper blob={selected.blob} fields={selected.row.doc!.fields} />
          <button
            onClick={() => {
              selected.row.reviewed = true;
              set([...rows]);
              view(undefined);
            }}
          >
            Approve recipient and terms
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        className="es-primary"
        disabled={busy || !rows.some((r) => r.doc?.status === 'Draft') || rows.some((r) => !r.reviewed)}
        onClick={() => process(true)}
      >
        Confirm and send offers
      </button>
    </section>
  );
}
