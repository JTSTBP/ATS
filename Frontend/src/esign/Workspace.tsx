import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, PenTool, Send, Clock, CheckCircle, Users, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthProvider';
import { request, download, type Doc, type EventRow, type Template } from './api';
import Prepare from './Prepare';
import Paper from './Paper';
import Settings from './Settings';
import Bulk from './Bulk';
import './sign.css';

const sections = [
  'Overview',
  'Offer Letters',
  'Agreements',
  'All Documents',
  'Templates',
  'Pending Signatures',
  'Completed Documents',
  'Archived',
];
const filters = ['', 'Offer', 'Agreement', '', '', 'pending', 'Completed', ''];
const statuses = [
  'Draft',
  'Sent',
  'Viewed',
  'Awaiting Signature',
  'Partially Signed',
  'Finalizing',
  'Completed',
  'Declined',
  'Cancelled',
  'Expired',
  'Failed',
];
const date = (v?: string) => (v ? new Date(v).toLocaleDateString('en-IN') : '—');
type List = { items: Doc[]; counts: Record<string, number>; total: number };
function csv(docs: Doc[]) {
  const rows = [
    ['Number', 'Type', 'Title', 'Created', 'Status', 'Signers', 'Deadline'],
    ...docs.map((d) => [d.number, d.type, d.title, d.created, d.status, String(d.signers.length), d.expires]),
  ];
  const data = rows
    .map((row) => row.map((v) => '"' + v.replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"').join(','))
    .join('\r\n');
  download(new Blob([data], { type: 'text/csv' }), 'documents.csv');
}
export default function Workspace() {
  const { user } = useAuth();
  const admin = user?.designation === 'Admin';
  const [params, navigate] = useSearchParams();
  const selected = params.get('doc');
  const [section, tab] = useState('Overview'),
    [filter, by] = useState(''),
    [page, to] = useState(1);
  const [search, find] = useState(''),
    [order, sort] = useState('newest');
  const [from, start] = useState(''),
    [until, end] = useState('');
  const [list, show] = useState<List>(),
    [doc, open] = useState<Doc>(),
    [editing, edit] = useState('');
  const [events, log] = useState<EventRow[]>([]),
    [templates, library] = useState<Template[]>([]);
  const [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [refresh, reload] = useState(0);
  const [preview, view] = useState<Blob>(),
    [family, version] = useState('');
  const [bulk, batch] = useState(false);
  const accessible = admin || user?.designation === 'Finance';
  useEffect(() => {
    if (!accessible) return;
    let current = true;
    fail('');
    log([]);
    view(undefined);
    open(undefined);
    version('');
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({
          order,
          page: String(page),
          archived: String(section === 'Archived'),
        });
        if (filter) query.set('filter', filter);
        if (search.trim()) query.set('search', search.trim());
        if (from) query.set('from', from + 'T00:00:00+05:30');
        if (until) query.set('to', new Date(Date.parse(until + 'T00:00:00+05:30') + 86400000).toISOString());
        const url = selected ? 'documents/' + encodeURIComponent(selected) : '';
        const [items, records, one, activity] = await Promise.all([
          !selected ? request<List>('documents?' + query) : undefined,
          request<Template[]>('templates'),
          url ? request<Doc>(url) : undefined,
          request<EventRow[]>(
            url ? url + '/events' : section === 'Audit Logs' ? 'audit-logs' : 'notifications',
          ),
        ]);
        if (current) {
          show(items);
          library(records);
          open(one);
          log(activity);
        }
      } catch (e) {
        if (current) fail((e as Error).message);
      }
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [accessible, selected, section, filter, page, search, order, from, until, refresh]);
  function jump(label: string, key = '') {
    edit('');
    batch(false);
    navigate({});
    tab(label);
    by(key);
    to(1);
    fail('');
  }
  function detail(id: string) {
    edit('');
    batch(false);
    navigate({ doc: id });
    reload((v) => v + 1);
  }
  async function run(fn: () => Promise<void>) {
    lock(true);
    fail('');
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function action(name: string, body: object = {}) {
    if (!doc || !confirm(name + ' · ' + doc.number + '?')) return;
    void run(async () =>
      detail(
        (
          await request<Doc>(
            'documents/' + doc.id + '/' + name,
            body,
            'POST',
            doc.version,
            crypto.randomUUID(),
          )
        ).id,
      ),
    );
  }
  function range(label: string) {
    const d = new Date(Date.now() + 19800000);
    if (label === 'Yesterday') d.setUTCDate(d.getUTCDate() - 1);
    end(label ? d.toISOString().slice(0, 10) : '');
    if (label === 'This week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    if (label === 'This month') d.setUTCDate(1);
    start(label ? d.toISOString().slice(0, 10) : '');
    to(1);
  }
  if (!accessible) return null;
  const timeline = (
    <section className="es-card">
      <h2>{section === 'Audit Logs' ? 'Audit logs' : 'Recent activity'}</h2>
      {!events.length && <p>No recorded activity.</p>}
      {events.slice(0, selected || section === 'Audit Logs' ? 40 : 6).map((e, i) => (
        <div key={i} className="es-event">
          <time>{new Date(e.at).toLocaleString()}</time>
          <strong>{e.action}</strong>
          <span>{e.actor}</span>
          {!selected && e.doc && <button onClick={() => detail(e.doc)}>View</button>}
        </div>
      ))}
    </section>
  );
  return (
    <main className="es">
      <header className="es-bar">
        <PenTool size={21} />
        <h1>E-Signature</h1>
        {!editing && !bulk && (
          <>
            <button onClick={() => reload((v) => v + 1)}>Refresh</button>
            <button
              className="es-primary"
              onClick={() => {
                navigate({});
                open(undefined);
                edit(section === 'Agreements' ? 'Agreement' : 'Offer');
              }}
            >
              <Plus size={16} />
              New document
            </button>
          </>
        )}
      </header>
      {!editing && !bulk && (
        <nav>
          {[...sections, ...(admin ? ['Settings', 'Audit Logs'] : [])].map((label, i) => (
            <button
              key={label}
              aria-current={!selected && section === label ? 'page' : undefined}
              onClick={() => jump(label, filters[i])}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {error && <p role="alert">{error}</p>}
      {editing ? (
        <Prepare
          initial={selected ? doc : undefined}
          type={editing}
          templates={templates}
          close={(d) => {
            edit('');
            if (d) detail(d.id);
          }}
        />
      ) : bulk ? (
        <Bulk templates={templates} done={() => jump('Offer Letters', 'Offer')} />
      ) : selected ? (
        doc && (
          <>
            <article className="es-card">
              <div className="es-bar">
                <button onClick={() => navigate({})}>← Back</button>
                <h2>{doc.title}</h2>
                <span className="es-pill">{doc.status}</span>
              </div>
              <p>
                {doc.number} · Created by {doc.creatorName} on {date(doc.created)} · Expires{' '}
                {date(doc.expires)}
              </p>
              {doc.previous && <button onClick={() => detail(doc.previous!)}>Previous version</button>}
              <div className="es-bar">
                {doc.status === 'Draft' && !doc.archived && (
                  <button className="es-primary" onClick={() => edit(doc.type)}>
                    Edit & send
                  </button>
                )}
                <button onClick={() => action('duplicate')}>Duplicate as draft</button>
                {['Draft', 'Completed', 'Expired', 'Cancelled', 'Declined', 'Failed'].includes(
                  doc.status,
                ) && (
                  <button onClick={() => action('archive')}>{doc.archived ? 'Restore' : 'Archive'}</button>
                )}
                {['Draft', 'Sent', 'Viewed', 'Awaiting Signature', 'Partially Signed'].includes(
                  doc.status,
                ) && <button onClick={() => action('cancel')}>Cancel request</button>}
                {doc.digest && (
                  <button
                    onClick={() =>
                      run(async () => view(await request<Blob>('documents/' + doc.id + '/original')))
                    }
                  >
                    Preview
                  </button>
                )}
                {(doc.status === 'Completed'
                  ? ['original', 'signed', 'certificate']
                  : doc.digest
                    ? ['original']
                    : []
                ).map((k) => (
                  <button
                    key={k}
                    onClick={() =>
                      run(async () =>
                        download(
                          await request<Blob>('documents/' + doc.id + '/' + k),
                          doc.number + '-' + k + '.pdf',
                        ),
                      )
                    }
                  >
                    Download {k}
                  </button>
                ))}
              </div>
              {doc.status === 'Draft' && doc.digest && (
                <div className="es-bar">
                  <select
                    aria-label="Template version"
                    value={family}
                    onChange={(e) => version(e.target.value)}
                  >
                    <option value="">New template</option>
                    {templates
                      .filter((t) => t.type === doc.type)
                      .map((t) => (
                        <option value={t.family} key={t.id}>
                          {t.title} v{t.version}
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={() =>
                      run(async () => {
                        const name = prompt(
                          'Save this PDF or text and field layout. Remove personal data from static content first. Template name?',
                        );
                        if (name) {
                          await request('templates', { doc: doc.id, title: name, family });
                          jump('Templates');
                        }
                      })
                    }
                  >
                    Save as template
                  </button>
                </div>
              )}
              {doc.finalHash && (
                <p>
                  SHA-256 · {doc.finalHash}
                  <br />
                  Verification reference · {doc.reference} ·{' '}
                  <a href="/verify" target="_blank" rel="noreferrer">
                    Verify PDF
                  </a>
                </p>
              )}
              {doc.signers.map((a) => (
                <div key={a.email} className="es-event">
                  <span>Step {a.signingStep}</span>
                  <strong>{a.name}</strong>
                  <span>
                    {a.email} · {a.signed ? 'Signed' : a.verified ? 'Verified' : a.status}
                  </span>
                  {a.status === 'notified' && a.invitationSent && (
                    <button disabled={busy} onClick={() => action('remind', { email: a.email })}>
                      Send reminder
                    </button>
                  )}
                </div>
              ))}
              {preview && <Paper blob={preview} fields={doc.fields} />}
            </article>
            {timeline}
          </>
        )
      ) : section === 'Settings' && admin ? (
        <Settings />
      ) : section === 'Audit Logs' && admin ? (
        timeline
      ) : section === 'Templates' ? (
        <section className="es-card">
          <h2>Templates</h2>
          <p>Save a prepared draft as a template. Choose it in Source when creating a new document.</p>
          {templates.map((t) => (
            <div className="es-event" key={t.id}>
              <span>{t.type}</span>
              <strong>
                {t.title} · v{t.version}
              </strong>
              <button
                onClick={() =>
                  run(async () => {
                    if (confirm('Archive this template version?')) {
                      await request('templates/' + t.id + '/archive', {});
                      reload((v) => v + 1);
                    }
                  })
                }
              >
                Archive
              </button>
            </div>
          ))}
        </section>
      ) : (
        <>
          <section className="es-bar">
            <input
              placeholder="Title, ID, signer or creator"
              aria-label="Search documents"
              type="search"
              value={search}
              onChange={(e) => {
                find(e.target.value);
                to(1);
              }}
            />
            <select aria-label="Created" value="" onChange={(e) => range(e.target.value)}>
              <option value="">Quick dates</option>
              {['Today', 'Yesterday', 'This week', 'This month'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <input
              aria-label="Created from"
              type="date"
              value={from}
              onChange={(e) => {
                start(e.target.value);
                to(1);
              }}
            />
            <input
              aria-label="Created until"
              type="date"
              value={until}
              onChange={(e) => {
                end(e.target.value);
                to(1);
              }}
            />
            <button
              onClick={() => {
                range('');
                find('');
                jump('Overview');
              }}
            >
              Reset
            </button>
            {section === 'Offer Letters' && <button onClick={() => batch(true)}>Bulk offers</button>}
          </section>
          {section === 'Overview' && list && (
            <section className="es-metrics">
              {(
                [
                  ['total', 'Documents', FileText],
                  ['Offer', 'Offer letters', Users],
                  ['Agreement', 'Agreements', PenTool],
                  ['pending', 'Awaiting action', Clock],
                  ['Completed', 'Completed', CheckCircle],
                  ['attention', 'Needs attention', Send],
                ] as const
              ).map(([key, label, Icon]) => (
                <button key={key} onClick={() => jump('All Documents', key)}>
                  <Icon size={17} />
                  {label}
                  <strong>{list.counts[key] || 0}</strong>
                </button>
              ))}
            </section>
          )}
          <section className="es-card">
            <div className="es-bar">
              <h2>
                {section === 'Overview' ? 'Recent documents' : section} · {list?.total ?? '…'}
              </h2>
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  jump('All Documents', e.target.value);
                }}
              >
                <option value="">All documents</option>
                {[
                  'Offer',
                  'Agreement',
                  'pending',
                  'attention',
                  'upcoming',
                  'overdue',
                  'counter',
                  'total',
                  ...statuses,
                ].map((k) => (
                  <option key={k} value={k}>
                    {k === 'counter'
                      ? 'Company countersignature'
                      : k === 'upcoming'
                        ? 'Expiring in 7 days'
                        : k}{' '}
                    ({list?.counts[k] || 0})
                  </option>
                ))}
              </select>
              <button onClick={() => sort(order === 'newest' ? 'oldest' : 'newest')}>
                {order === 'newest' ? 'Newest first' : 'Oldest first'}
              </button>
              <button disabled={!list?.items.length} onClick={() => list && csv(list.items)}>
                Export page
              </button>
            </div>
            {!list?.items.length ? (
              <p>{list ? 'No documents in this view.' : 'Loading documents…'}</p>
            ) : (
              <div className="es-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Document',
                        'Recipient',
                        'Status',
                        'Signed',
                        'Creator',
                        'Created',
                        'Sent',
                        'Last reminder',
                        'Expiry',
                      ].map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <button onClick={() => detail(d.id)}>{d.title}</button>
                          <small>
                            {d.number} · {d.type}
                          </small>
                        </td>
                        <td>
                          {d.signers[0]?.name}
                          <small>{d.signers[0]?.email}</small>
                        </td>
                        <td>
                          <span className="es-pill">{d.status}</span>
                        </td>
                        <td>
                          {d.signers.filter((a) => a.signed).length}/{d.signers.length}
                        </td>
                        <td>{d.creatorName}</td>
                        <td>{date(d.created)}</td>
                        <td>{date(d.sent)}</td>
                        <td>{date(d.lastReminder)}</td>
                        <td>{date(d.expires)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="es-bar">
              <button disabled={page === 1} onClick={() => to(page - 1)}>
                Previous
              </button>
              Page {page}
              <button disabled={!list || page * 20 >= list.total} onClick={() => to(page + 1)}>
                Next
              </button>
            </div>
          </section>
          {section === 'Overview' && timeline}
        </>
      )}
    </main>
  );
}
