const { PDFDocument, PDFDict, PDFName, PDFArray, StandardFonts, rgb } = require('pdf-lib');
const {
  getDisplayedPageGeometry: geometry,
  drawOnDisplayedPage: draw,
} = require('./vendor/services/pdf-page-geometry');
const { saveSealedPdf, sealIdentityFromPkcs12 } = require('./vendor/services/pdf-seal');
const { X509Certificate, createPrivateKey } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { check, hash } = require('./store');

function identity() {
  const key = process.env.ESIGN_P12_PATH;
  check(key && process.env.ESIGN_P12_PASSWORD, 'Company sealing identity unavailable', 503);
  const signer = sealIdentityFromPkcs12(fs.readFileSync(key), process.env.ESIGN_P12_PASSWORD);
  const cert = new X509Certificate(signer.certificateChainPem[0]);
  check(
    cert.checkPrivateKey(createPrivateKey(signer.privateKeyPem)) &&
      Date.parse(cert.validFrom) <= Date.now() &&
      Date.parse(cert.validTo) > Date.now(),
    'Invalid or expired sealing identity',
    503,
  );
  return signer;
}
function verifySeal(bytes, pem) {
  const b = Buffer.from(bytes);
  const ranges = [...b.toString('latin1').matchAll(/\/ByteRange \[0 (\d+) (\d+) (\d+)\]/g)];
  check(ranges.length === 1, 'Invalid seal');
  const [end, start, len] = ranges[0].slice(1).map(Number);
  check(
    start + len === b.length && b[end] === 60 && b[start - 1] === 62 && end < start,
    'Invalid byte range',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-verify-'));
  const content = path.join(dir, 'content.bin'),
    sig = path.join(dir, 'seal.der'),
    cert = path.join(dir, 'public.pem');
  try {
    fs.writeFileSync(sig, Buffer.from(b.toString('ascii', end + 1, start - 1), 'hex'), { mode: 0o600 });
    fs.writeFileSync(cert, pem, { mode: 0o600 });
    fs.writeFileSync(content, Buffer.concat([b.subarray(0, end), b.subarray(start)]), { mode: 0o600 });
    execFileSync(
      process.env.ESIGN_OPENSSL || 'openssl',
      [
        'cms',
        '-verify',
        '-binary',
        '-inform',
        'DER',
        '-in',
        sig,
        '-content',
        content,
        '-nointern',
        '-certfile',
        cert,
        '-noverify',
      ],
      {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
        timeout: 15000,
      },
    );
    return true;
  } finally {
    for (const f of [sig, cert, content]) if (fs.existsSync(f)) fs.unlinkSync(f);
    fs.rmdirSync(dir);
  }
}
async function finish(pdf, signer) {
  const b = Buffer.from(
    await saveSealedPdf(pdf, signer, { name: 'Jobs Territory', reason: 'Document integrity seal' }),
  );
  verifySeal(b, signer.certificateChainPem[0]);
  return b;
}
async function inspect(bytes) {
  check(
    bytes.length <= 6 * 1024 * 1024 && bytes.subarray(0, 5).toString() === '%PDF-',
    'Expected a PDF up to 6 MB',
  );
  let pdf;
  try {
    pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  } catch {
    check(false, 'Invalid or protected PDF');
  }
  check(pdf.getPageCount() > 0 && pdf.getPageCount() <= 60, 'Expected 1–60 pages');
  const seen = new Set();
  function visit(o) {
    if (seen.has(o)) return;
    seen.add(o);
    if (o instanceof PDFName)
      check(
        !/^(JS|JavaScript|AA|OpenAction|Launch|EmbeddedFiles?|XFA|RichMedia|AcroForm|Sig|ByteRange|Annots|OCProperties|GoToR|URI|SubmitForm|Filespec|UserUnit)$/.test(
          o.decodeText(),
        ),
        'Upload a flat PDF without scripts, signatures, links or annotations',
      );
    if (o instanceof PDFDict)
      for (const [k, v] of o.entries()) {
        if (k.decodeText() === 'Annots' && v instanceof PDFArray && v.size() === 0) continue;
        visit(k);
        visit(v);
      }
    else if (o instanceof PDFArray) for (const v of o.asArray()) visit(v);
    else if (o?.dict) visit(o.dict);
  }
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) visit(obj);
  for (const page of pdf.getPages()) {
    const g = geometry(page);
    check(
      page.getRotation().angle % 90 === 0 && [g.widthPt, g.heightPt].every((v) => v >= 60 && v <= 2400),
      'Unsupported page size or rotation',
    );
  }
  return pdf;
}
function printable(text) {
  check(
    typeof text === 'string' && !/[^\x20-\x7e\n\r]/.test(text),
    'Use Latin ASCII text or upload a pre-rendered PDF',
  );
  return text;
}
async function render(text) {
  printable(text);
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  let page, y;
  const next = () => {
    page = pdf.addPage([595, 842]);
    y = 782;
  };
  next();
  for (const line of text.replace(/\r/g, '').split('\n')) {
    let value = '';
    const flush = () => {
      if (y < 75) next();
      page.drawText(value, { font, size: 11, x: 48, y, color: rgb(0.08, 0.14, 0.24) });
      y -= 17;
      value = '';
    };
    for (const word of line.split(/(\s+)/)) {
      if (font.widthOfTextAtSize(value + word, 11) > 495) flush();
      for (const c of word) {
        if (font.widthOfTextAtSize(value + c, 11) > 495) flush();
        value += c;
      }
    }
    flush();
  }
  check(pdf.getPageCount() <= 60, 'Document too long');
  return Buffer.from(await pdf.save());
}
function merge(content, values) {
  const text = content.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    check(
      Object.hasOwn(values, key) && typeof values[key] === 'string' && values[key].trim(),
      'Missing ' + key,
    );
    return values[key];
  });
  check(!text.includes('{{') && !text.includes('}}'), 'Unresolved placeholders');
  return text;
}
const types = [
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
function fields(list, signers, pdf) {
  check(Array.isArray(list) && list.length <= 100);
  const ids = new Set();
  return list.map((f) => {
    check(
      f &&
        /^[a-zA-Z0-9-]{1,50}$/.test(f.id) &&
        typeof f.id === 'string' &&
        !ids.has(f.id) &&
        f.id !== 'constructor',
      'Invalid field identifier',
    );
    ids.add(f.id);
    const { x, y, w, h, page, owner, type, id } = f;
    check(
      Number.isInteger(page) &&
        page >= 0 &&
        page < pdf.getPageCount() &&
        Number.isInteger(owner) &&
        signers[owner] &&
        types.includes(type),
      'Check field assignment',
    );
    check(
      [x, y, w, h].every(Number.isFinite) &&
        x >= 0 &&
        y >= 0 &&
        w >= 0.025 &&
        h >= 0.015 &&
        x + w <= 1.000001 &&
        y + h <= 1.000001,
      'Field outside page',
    );
    return { x, y, w, h, page, owner, type, id, required: f.required !== false };
  });
}
async function stamp(pdf, d) {
  const regular = await pdf.embedFont(StandardFonts.Helvetica),
    script = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic);
  for (const f of d.fields) {
    const a = d.signers[f.owner];
    if (!a.signed) continue;
    const v = a.answers[f.id];
    check(!f.required || v, 'Complete all required fields');
    if (!v) continue;
    const page = pdf.getPage(f.page),
      g = geometry(page);
    const x = f.x * g.widthPt,
      y = (1 - f.y - f.h) * g.heightPt,
      w = f.w * g.widthPt,
      h = f.h * g.heightPt;
    await draw(page, g, () => {
      if (Array.isArray(v)) {
        check(
          ['Signature', 'Initials'].includes(f.type) && v.length <= 1500 && v.length >= 3,
          'Invalid drawing',
        );
        let length = 0;
        v.forEach((p, i) => {
          check(
            Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
            'Invalid stroke',
          );
          if (i && !p[2]) {
            const q = v[i - 1];
            length += Math.hypot(p[0] - q[0], p[1] - q[1]);
            page.drawLine({
              start: { x: x + q[0] * w, y: y + (1 - q[1]) * h },
              end: { x: x + p[0] * w, y: y + (1 - p[1]) * h },
              thickness: 1.2,
            });
          }
        });
        check(length > 0.08, 'Draw your signature');
      } else {
        const value = printable(v);
        check(value.trim() && !/[\r\n]/.test(value) && value.length <= 200, 'Invalid field text');
        const font = ['Signature', 'Initials'].includes(f.type) ? script : regular;
        const size = Math.min(20, h * 0.78, w / font.widthOfTextAtSize(value, 1));
        check(size >= 6, 'Text too long for ' + f.type);
        page.drawText(value, { x, y: y + (h - size) * 0.5 + size * 0.17, size, font });
      }
    });
  }
}
async function validateSeal() {
  const signer = identity();
  const probe = await PDFDocument.create();
  probe.addPage([100, 100]);
  await finish(probe, signer);
}
async function complete(bytes, d, events) {
  const signer = identity(),
    pdf = await inspect(bytes);
  check(
    d.signers.every((a) => a.signed && a.verified && a.consent && a.versionHash === d.original.digest),
    'Incomplete evidence',
  );
  await stamp(pdf, d);
  const signed = await finish(pdf, signer);
  const audit = [
    'JOBS TERRITORY     /     CERTIFICATE OF COMPLETION',
    d.number,
    d.title,
    d.type,
    d.id,
    'Original SHA-256 ' + d.original.digest,
    'Completed SHA-256 ' + hash(signed),
    'Verification ' + d.reference,
    'Sender ' + d.sender,
    'Completed ' + d.completed,
    'Consent: ' + d.consent,
    ...d.signers.map((a) =>
      [a.name, a.email, 'Email OTP', a.verified, 'Consent', a.consent, 'Signed', a.signed, 'IP', a.ip].join(
        ' ',
      ),
    ),
    'Activity through final signature',
    ...events.map((e) => [e.at, e.action, e.actor, e.ip].join(' ')),
    'Activity proof ' + d.head,
    'Simple electronic signatures. The company seal protects file integrity.',
  ].join('\n');
  const certificate = await finish(await PDFDocument.load(await render(audit)), signer);
  return { signed, certificate, pem: signer.certificateChainPem[0] };
}
module.exports = {
  validateSeal,
  inspect,
  render,
  merge,
  fields,
  printable,
  identity,
  verifySeal,
  stamp,
  complete,
};
