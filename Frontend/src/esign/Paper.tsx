import { useState, useEffect, useRef } from 'react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Field, Person } from './api';
GlobalWorkerOptions.workerSrc = worker;

const kinds = [
  'Signature',
  'Initials',
  'Full name',
  'Date',
  'Text',
  'Email',
  'Checkbox',
  'Designation',
  'Company name',
];
export default function Paper({
  blob,
  fields,
  people = [],
  change,
  focus,
}: {
  blob: Blob;
  fields: Field[];
  people?: Person[];
  change?: (rows: Field[]) => void;
  focus?: (id: string) => void;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [page, pageTo] = useState(0),
    [zoom, scale] = useState(100);
  const [type, choose] = useState(kinds[0]),
    [owner, assign] = useState(0);
  const [error, fail] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | undefined;
    setDoc(undefined);
    pageTo(0);
    fail('');
    setReady(false);
    blob
      .arrayBuffer()
      .then((bytes) => {
        if (cancelled) return;
        task = getDocument({
          data: new Uint8Array(bytes),
          isEvalSupported: false,
          enableXfa: false,
          disableAutoFetch: true,
        });
        return task.promise.then((pdf) => {
          if (!cancelled) setDoc(pdf);
        });
      })
      .catch(() => {
        if (!cancelled) fail('Unable to open this PDF');
      });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [blob]);
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setReady(false);
    doc
      .getPage(page + 1)
      .then(async (p) => {
        const surface = document.createElement('canvas');
        const viewport = p.getViewport({ scale: Math.min(2, 2400 / Math.max(...p.view.map(Math.abs))) });
        surface.width = viewport.width;
        surface.height = viewport.height;
        await p.render({ canvas: surface, viewport }).promise;
        const target = canvas.current;
        if (cancelled || !target) return;
        target.width = surface.width;
        target.height = surface.height;
        target.getContext('2d')?.drawImage(surface, 0, 0);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) fail('Unable to display this page');
      });
    return () => {
      cancelled = true;
    };
  }, [doc, page]);
  function update(f: Field, patch: Partial<Field>) {
    change?.(fields.map((item) => (item.id === f.id ? { ...f, ...patch } : item)));
  }
  function drag(e: React.PointerEvent<HTMLDivElement>, f: Field) {
    if (!change) return;
    const target = e.currentTarget,
      rect = target.parentElement!.getBoundingClientRect();
    const resize = (e.target as HTMLElement).dataset.resize;
    target.setPointerCapture(e.pointerId);
    target.onpointermove = (event) => {
      const dx = (event.clientX - e.clientX) / rect.width,
        dy = (event.clientY - e.clientY) / rect.height;
      update(
        f,
        resize
          ? {
              w: Math.max(0.04, Math.min(1 - f.x, f.w + dx)),
              h: Math.max(0.018, Math.min(1 - f.y, f.h + dy)),
            }
          : { x: Math.max(0, Math.min(1 - f.w, f.x + dx)), y: Math.max(0, Math.min(1 - f.h, f.y + dy)) },
      );
    };
    target.onlostpointercapture = () => {
      target.onpointermove = null;
    };
  }
  function add(x = 0.1, y = 0.15) {
    if (!change || !people[owner] || !ready) return;
    change([
      ...fields,
      {
        id: crypto.randomUUID(),
        type,
        owner,
        page,
        x: Math.min(0.72, Math.max(0, x)),
        y: Math.min(0.94, Math.max(0, y)),
        w: 0.27,
        h: 0.05,
        required: true,
      },
    ]);
  }
  return (
    <section className="es-paper">
      <div className="es-bar">
        <button disabled={page === 0} onClick={() => pageTo(page - 1)}>
          Previous
        </button>
        <span>
          Page {page + 1} / {doc?.numPages || '…'}
        </span>
        <button disabled={!doc || page + 1 >= doc.numPages} onClick={() => pageTo(page + 1)}>
          Next
        </button>
        <select aria-label="Zoom" value={zoom} onChange={(e) => scale(+e.target.value)}>
          {[75, 100, 125, 150, 200, 250].map((n) => (
            <option key={n} value={n}>
              {n}%
            </option>
          ))}
        </select>
      </div>
      {change && (
        <div className="es-bar">
          <select aria-label="Assign field" value={owner} onChange={(e) => assign(+e.target.value)}>
            {people.map((a, i) => (
              <option key={i} value={i}>
                {a.name}
              </option>
            ))}
          </select>
          <select aria-label="Field type" value={type} onChange={(e) => choose(e.target.value)}>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', 'new-field')}
            disabled={!ready || !people[owner]}
            onClick={() => add()}
          >
            + Add field
          </button>
          <small>Drag onto the PDF or click the page. Drag a corner to resize.</small>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="es-scroll">
        <div
          className="es-sheet"
          style={{ width: zoom + '%' }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            if (e.dataTransfer.getData('text/plain') === 'new-field')
              add((e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height);
          }}
        >
          <canvas
            ref={canvas}
            style={{ width: '100%', display: 'block', opacity: ready ? 1 : 0 }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              add((e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height);
            }}
          />
          {ready &&
            fields
              .filter((f) => f.page === page)
              .map((f) => (
                <div
                  className="es-box"
                  key={f.id}
                  style={{
                    left: f.x * 100 + '%',
                    top: f.y * 100 + '%',
                    width: f.w * 100 + '%',
                    height: f.h * 100 + '%',
                    touchAction: change ? 'none' : 'auto',
                  }}
                  onPointerDown={(e) => drag(e, f)}
                  onClick={() => focus?.(f.id)}
                >
                  {f.owner + 1} · {f.type}
                  {f.required ? ' *' : ''}
                  {change && <i data-resize="yes" />}
                </div>
              ))}
        </div>
      </div>
      {change &&
        fields.map(
          (f, i) =>
            f.page === page && (
              <div key={f.id} className="es-bar">
                <strong>
                  {i + 1}. {f.type}
                </strong>
                <select
                  aria-label="Field recipient"
                  value={f.owner}
                  onChange={(e) => update(f, { owner: +e.target.value })}
                >
                  {people.map((a, n) => (
                    <option key={n} value={n}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={f.required}
                    onChange={(e) => update(f, { required: e.target.checked })}
                  />
                  Required
                </label>
                <button onClick={() => change(fields.filter((v) => v.id !== f.id))}>Remove</button>
              </div>
            ),
        )}
    </section>
  );
}
