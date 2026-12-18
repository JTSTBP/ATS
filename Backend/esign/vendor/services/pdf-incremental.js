// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PdfUpdateError = void 0;
exports.reserveObjectNumbers = reserveObjectNumbers;
exports.readTrailer = readTrailer;
exports.appendIncrementalUpdate = appendIncrementalUpdate;
exports.signaturePlaceholder = signaturePlaceholder;
exports.digestOfRanges = digestOfRanges;
exports.prepareSignedUpdate = prepareSignedUpdate;
exports.fillSignature = fillSignature;
exports.appendSignedUpdate = appendSignedUpdate;
exports.snapshot = snapshot;
exports.changedObjects = changedObjects;
exports.hasSignature = hasSignature;
exports.findSignatures = findSignatures;
exports.appendDocumentSecurityStore = appendDocumentSecurityStore;
exports.appendDocumentTimestamp = appendDocumentTimestamp;
exports.hasDocumentSecurityStore = hasDocumentSecurityStore;
const node_crypto_1 = require("node:crypto");
const pdf_lib_1 = require("pdf-lib");
// Incremental updates: new and changed objects appended after the end of a
// PDF, with their own cross-reference section, leaving every earlier byte
// as it was. That is the only way to add to a signed PDF without breaking
// its signatures, and it is how long-term validation data and archive
// timestamps go in after the seal.
//
// This handles the files SignuDoc itself writes: a classic cross-reference
// table (pdf-lib saved with object streams off), possibly followed by
// earlier updates of the same kind. It also takes a file whose last section
// is a cross-reference stream, which is how most programs save a PDF they
// have signed: the update is a classic section that points back at it with
// /Prev, and readers follow the chain.
class PdfUpdateError extends Error {
    constructor(message, options) {
        super(message, options);
        this.name = "PdfUpdateError";
    }
}
exports.PdfUpdateError = PdfUpdateError;
const BYTE_RANGE_PLACEHOLDER = "/ByteRange [0 0000000000 0000000000 0000000000]";
// A whole PDF can be tens of megabytes, and a function's memory is limited
// and billed. So the file is never copied or turned into one big string
// here: it is searched through a Buffer view of the same memory, and only
// the short pieces that are parsed are decoded.
/** A Buffer over the same memory, for its search and string methods. */
function bufferView(bytes) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
/** A plain Uint8Array over a Buffer's memory, without copying it. */
function plainView(buffer) {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}
function parseRef(text) {
    const match = text ? /^(\d+)\s+(\d+)\s+R$/.exec(text.trim()) : null;
    return match
        ? { generation: Number(match[2]), number: Number(match[1]) }
        : null;
}
function refText(ref) {
    return `${String(ref.number)} ${String(ref.generation)} R`;
}
/** The dictionary that starts at `start` ("<<"), nested ones included. */
function dictionaryAt(text, start) {
    let depth = 0;
    for (let index = start; index < text.length - 1; index += 1) {
        const pair = text.slice(index, index + 2);
        if (pair === "<<") {
            depth += 1;
            index += 1;
        }
        else if (pair === ">>") {
            depth -= 1;
            index += 1;
            if (depth === 0) {
                return text.slice(start, index + 1);
            }
        }
    }
    throw new PdfUpdateError("The PDF trailer is not closed.");
}
/**
 * pdf-lib does not count a file's cross-reference streams and object
 * streams as objects, so a new object it registers can take one of their
 * numbers, which strict readers refuse. Objects added for an update start
 * at the file's /Size instead.
 */
function reserveObjectNumbers(document, trailer) {
    document.context.largestObjectNumber = Math.max(document.context.largestObjectNumber, trailer.size - 1);
}
function readTrailer(bytes) {
    // Only the end of the file is needed, and a trailer is short.
    const tailStart = Math.max(0, bytes.length - 4096);
    const tail = Buffer.from(bytes.subarray(tailStart)).toString("latin1");
    const marker = tail.lastIndexOf("startxref");
    const startxref = Number(/startxref\s+(\d+)/.exec(tail.slice(marker))?.[1]);
    if (marker === -1 || !Number.isFinite(startxref)) {
        throw new PdfUpdateError("The PDF has no cross-reference offset.");
    }
    // From the last cross-reference section to the end: the xref table and
    // the trailer, not the document.
    const text = bufferView(bytes).toString("latin1", startxref);
    // A cross-reference stream is an object whose dictionary holds what a
    // classic section's trailer does.
    const isStream = !text.startsWith("xref") && /^\d+\s+\d+\s+obj\b/.test(text);
    if (!isStream && !text.startsWith("xref")) {
        throw new PdfUpdateError("The PDF has no cross-reference section.");
    }
    const trailerAt = isStream ? 0 : text.indexOf("trailer");
    const dictionaryStart = text.indexOf("<<", trailerAt);
    if (trailerAt === -1 || dictionaryStart === -1) {
        throw new PdfUpdateError("The PDF has no trailer.");
    }
    const dictionary = dictionaryAt(text, dictionaryStart);
    if (/\/Encrypt\b/.test(dictionary)) {
        throw new PdfUpdateError("Encrypted PDFs cannot be updated here.");
    }
    const size = Number(/\/Size\s+(\d+)/.exec(dictionary)?.[1]);
    const root = parseRef(/\/Root\s+(\d+\s+\d+\s+R)/.exec(dictionary)?.[1]);
    if (!Number.isFinite(size) || !root) {
        throw new PdfUpdateError("The PDF trailer has no size or root.");
    }
    return {
        id: /\/ID\s*(\[[^\]]*\])/.exec(dictionary)?.[1] ?? null,
        info: /\/Info\s+(\d+\s+\d+\s+R)/.exec(dictionary)?.[1] ?? null,
        root,
        size,
        startxref,
    };
}
/**
 * Appends one update holding `objects`. An object with the number of an
 * existing one replaces it; any other number must be new, from
 * `nextObjectNumber` up.
 */
function appendIncrementalUpdate(bytes, objects) {
    if (objects.length === 0) {
        return bytes;
    }
    const trailer = readTrailer(bytes);
    const parts = [bufferView(bytes)];
    let position = bytes.length;
    const offsets = new Map();
    const push = (part) => {
        parts.push(part);
        position += part.length;
    };
    if (bytes[bytes.length - 1] !== 0x0a) {
        push(Buffer.from("\n", "latin1"));
    }
    for (const object of objects) {
        offsets.set(object.ref.number, {
            generation: object.ref.generation,
            offset: position,
        });
        push(Buffer.concat([
            Buffer.from(`${String(object.ref.number)} ${String(object.ref.generation)} obj\n`, "latin1"),
            object.body,
            Buffer.from("\nendobj\n", "latin1"),
        ]));
    }
    const xrefOffset = position;
    const numbers = [...offsets.keys()].sort((a, b) => a - b);
    let xref = "xref\n";
    for (let index = 0; index < numbers.length;) {
        let end = index;
        while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) {
            end += 1;
        }
        xref += `${String(numbers[index])} ${String(end - index + 1)}\n`;
        for (let entry = index; entry <= end; entry += 1) {
            const { generation, offset } = offsets.get(numbers[entry]);
            xref += `${String(offset).padStart(10, "0")} ${String(generation).padStart(5, "0")} n\r\n`;
        }
        index = end + 1;
    }
    const size = Math.max(trailer.size, numbers[numbers.length - 1] + 1);
    xref +=
        "trailer\n<<\n" +
            `/Size ${String(size)}\n` +
            `/Root ${refText(trailer.root)}\n` +
            (trailer.info ? `/Info ${trailer.info}\n` : "") +
            (trailer.id ? `/ID ${trailer.id}\n` : "") +
            `/Prev ${String(trailer.startxref)}\n` +
            ">>\n" +
            `startxref\n${String(xrefOffset)}\n%%EOF\n`;
    push(Buffer.from(xref, "latin1"));
    // The one copy an update needs: the file, now longer, in new memory.
    return plainView(Buffer.concat(parts, position));
}
/** A signature dictionary's /ByteRange and /Contents, to fill in later. */
function signaturePlaceholder(contentsBytes) {
    return `${BYTE_RANGE_PLACEHOLDER}\n/Contents <${"0".repeat(contentsBytes * 2)}>`;
}
/** SHA-256 of what a signature covers, from its ranges. */
function digestOfRanges(ranges) {
    const hash = (0, node_crypto_1.createHash)("sha256");
    for (const range of ranges) {
        hash.update(range);
    }
    return hash.digest();
}
/**
 * Appends an update whose objects include one signature dictionary written
 * with `signaturePlaceholder`, and sets its byte range. The signature goes
 * in later, with `fillSignature`, so it can be made elsewhere (a trust
 * service provider) between the two.
 */
function prepareSignedUpdate(bytes, objects) {
    const prepared = appendIncrementalUpdate(bytes, objects);
    const updated = bufferView(prepared);
    // The placeholder is in the update, so only that is searched.
    const rangeAt = updated.indexOf(BYTE_RANGE_PLACEHOLDER, bytes.length, "latin1");
    const contentsAt = rangeAt === -1 ? -1 : updated.indexOf("/Contents <", rangeAt, "latin1");
    if (rangeAt === -1 || contentsAt === -1) {
        throw new PdfUpdateError("The update has no signature placeholder.");
    }
    const open = contentsAt + "/Contents ".length;
    const close = updated.indexOf(">", open, "latin1");
    const range = [0, open, close + 1, updated.length - close - 1];
    const rangeText = `/ByteRange [${range.join(" ")}]`;
    if (rangeText.length > BYTE_RANGE_PLACEHOLDER.length) {
        throw new PdfUpdateError("The PDF is too large to sign here.");
    }
    updated.write(rangeText.padEnd(BYTE_RANGE_PLACEHOLDER.length, " "), rangeAt, "latin1");
    return {
        bytes: prepared,
        signedRanges: [prepared.subarray(0, open), prepared.subarray(close + 1)],
    };
}
/** "0", which an empty signature slot is filled with. */
const ZERO = 0x30;
/** fillSignature, writing into `prepared` itself. */
function fillSignatureInPlace(prepared, signature) {
    const updated = bufferView(prepared);
    const rangeAt = updated.lastIndexOf("/ByteRange [", undefined, "latin1");
    const match = rangeAt === -1
        ? null
        : /^\/ByteRange \[0 (\d+) (\d+) (\d+)\s*\]/.exec(updated.toString("latin1", rangeAt, rangeAt + BYTE_RANGE_PLACEHOLDER.length + 1));
    if (!match) {
        throw new PdfUpdateError("The PDF has no signature slot to fill.");
    }
    const open = Number(match[1]);
    const close = Number(match[2]) - 1;
    const [, , resume, rest] = match.map(Number);
    let empty = updated[open] === 0x3c && updated[close] === 0x3e;
    for (let index = open + 1; empty && index < close; index += 1) {
        empty = updated[index] === ZERO;
    }
    if (!empty || resume + rest !== updated.length) {
        throw new PdfUpdateError("The signature slot is not empty, or has moved.");
    }
    const hex = signature.toString("hex");
    if (hex.length > close - open - 1) {
        throw new PdfUpdateError(`The signature (${String(signature.length)} bytes) does not fit its placeholder.`);
    }
    updated.write(hex, open + 1, "latin1");
    return prepared;
}
/**
 * Puts a signature into the empty slot of the file's last signature. The
 * file passed in is left as it was; the signed file is a copy.
 */
function fillSignature(prepared, signature) {
    // new Uint8Array() copies; a Buffer's slice() would be a view of the same
    // memory.
    return fillSignatureInPlace(new Uint8Array(prepared), signature);
}
/**
 * Appends an update whose objects include one signature dictionary written
 * with `signaturePlaceholder`, then fills in its byte range and the value
 * `sign` makes over the bytes that range covers.
 */
async function appendSignedUpdate(bytes, objects, sign) {
    const prepared = prepareSignedUpdate(bytes, objects);
    // The update was made here, so it can be signed in place.
    return fillSignatureInPlace(prepared.bytes, await sign(prepared.signedRanges));
}
// --- What an edit changed ------------------------------------------------
function serialize(object) {
    const buffer = new Uint8Array(object.sizeInBytes());
    object.copyBytesInto(buffer, 0);
    return Buffer.from(buffer);
}
/** How every object looks before an edit, to find what the edit changed. */
function snapshot(document) {
    const result = new Map();
    for (const [ref, object] of document.context.enumerateIndirectObjects()) {
        result.set(ref.tag, {
            object,
            // Streams are compared by identity: pdf-lib never edits one in place.
            text: object instanceof pdf_lib_1.PDFStream
                ? object.dict.toString()
                : object.toString(),
        });
    }
    return result;
}
/** The object numbers reachable from the catalog. */
function reachable(document, root) {
    const seen = new Set();
    const stack = [root];
    while (stack.length > 0) {
        const value = stack.pop();
        if (value instanceof pdf_lib_1.PDFRef) {
            if (seen.has(value.tag)) {
                continue;
            }
            seen.add(value.tag);
            const target = document.context.lookup(value);
            if (target) {
                stack.push(target);
            }
        }
        else if (value instanceof pdf_lib_1.PDFDict) {
            for (const [, entry] of value.entries()) {
                stack.push(entry);
            }
        }
        else if (value instanceof pdf_lib_1.PDFArray) {
            for (let index = 0; index < value.size(); index += 1) {
                stack.push(value.get(index));
            }
        }
        else if (value instanceof pdf_lib_1.PDFStream) {
            stack.push(value.dict);
        }
    }
    return seen;
}
/** The objects an edit added or changed that the document still uses. */
function changedObjects(document, before, root) {
    const used = reachable(document, root);
    const objects = [];
    for (const [ref, object] of document.context.enumerateIndirectObjects()) {
        if (!used.has(ref.tag)) {
            continue;
        }
        const previous = before.get(ref.tag);
        const changed = !previous ||
            previous.object !== object ||
            previous.text !==
                (object instanceof pdf_lib_1.PDFStream
                    ? object.dict.toString()
                    : object.toString());
        if (changed) {
            objects.push({
                body: serialize(object),
                ref: { generation: ref.generationNumber, number: ref.objectNumber },
            });
        }
    }
    return objects;
}
/** The DER element at the start of a padded signature slot. */
function withoutPadding(slot) {
    if (slot.length < 2) {
        return slot;
    }
    const first = slot[1];
    const lengthBytes = first < 0x80 ? 0 : first & 0x7f;
    // A damaged slot (in a file someone else signed) can name a length that
    // cannot be read. It is returned whole rather than stopping the caller.
    if (lengthBytes > 4 || 2 + lengthBytes > slot.length) {
        return slot;
    }
    const length = lengthBytes === 0 ? first : slot.readUIntBE(2, lengthBytes);
    return slot.subarray(0, Math.min(slot.length, 2 + lengthBytes + length));
}
/** Long enough for "/ByteRange [a b c d]" with any spacing a writer uses. */
const BYTE_RANGE_WINDOW = 160;
/**
 * Whether the file holds at least one signature or document timestamp: a
 * /ByteRange whose second range starts at a hex string's opening "<" and
 * whose third ends just after its ">". Stops at the first, and decodes
 * nothing, so an upload full of fake byte ranges costs one pass.
 */
function hasSignature(bytes) {
    const pdf = bufferView(bytes);
    const pattern = /^\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/;
    for (let at = pdf.indexOf("/ByteRange", 0, "latin1"); at !== -1; at = pdf.indexOf("/ByteRange", at + 1, "latin1")) {
        const match = pattern.exec(pdf.toString("latin1", at, at + BYTE_RANGE_WINDOW));
        if (match &&
            pdf[Number(match[2])] === 0x3c &&
            pdf[Number(match[3]) - 1] === 0x3e) {
            return true;
        }
    }
    return false;
}
/** Every signature and document timestamp in the file, oldest first. */
function findSignatures(bytes) {
    const pdf = bufferView(bytes);
    const pattern = /^\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/;
    const found = [];
    const seen = new Set();
    for (let at = pdf.indexOf("/ByteRange", 0, "latin1"); at !== -1; at = pdf.indexOf("/ByteRange", at + 1, "latin1")) {
        const match = pattern.exec(pdf.toString("latin1", at, at + BYTE_RANGE_WINDOW));
        if (!match) {
            continue;
        }
        const range = match.slice(1, 5).map(Number);
        const [, length, resume] = range;
        if (seen.has(length) || pdf[length] !== 0x3c || pdf[resume - 1] !== 0x3e) {
            continue;
        }
        seen.add(length);
        // The /SubFilter sits in the same dictionary, before or after.
        const dictionaryStart = pdf.lastIndexOf("<<", at, "latin1");
        const around = pdf.toString("latin1", Math.max(0, dictionaryStart), resume + 200);
        const subFilter = /\/SubFilter\s*\/([A-Za-z0-9.#]+)/.exec(around)?.[1];
        found.push({
            byteRange: range,
            contents: withoutPadding(Buffer.from(pdf.toString("latin1", length + 1, resume - 1), "hex")),
            subFilter: subFilter ?? null,
        });
    }
    return found.sort((a, b) => a.byteRange[1] - b.byteRange[1]);
}
/**
 * Loads the file's latest version with pdf-lib, to read the objects an
 * update changes. Nothing is saved from it: the update is written by hand.
 */
async function loadLatest(bytes) {
    const document = await pdf_lib_1.PDFDocument.load(bytes, { updateMetadata: false });
    const trailer = readTrailer(bytes);
    let next = Math.max(trailer.size, document.context.largestObjectNumber + 1);
    return {
        allocate() {
            const ref = { generation: 0, number: next };
            next += 1;
            return ref;
        },
        document,
        trailer,
    };
}
function objectBody(value) {
    return Buffer.from(value.toString(), "latin1");
}
function streamBody(data) {
    return Buffer.concat([
        Buffer.from(`<<\n/Length ${String(data.length)}\n>>\nstream\n`, "latin1"),
        bufferView(data),
        Buffer.from("\nendstream", "latin1"),
    ]);
}
function toPdfRef(ref) {
    return pdf_lib_1.PDFRef.of(ref.number, ref.generation);
}
function fromPdfRef(ref) {
    return { generation: ref.generationNumber, number: ref.objectNumber };
}
function digestOf(data) {
    return (0, node_crypto_1.createHash)("sha256").update(data).digest("hex");
}
/** The streams an existing /DSS lists, by kind, with their digests. */
function existingDssEntries(document, dss) {
    const result = {
        CRLs: { digests: new Set(), refs: [] },
        Certs: { digests: new Set(), refs: [] },
        OCSPs: { digests: new Set(), refs: [] },
    };
    if (!dss) {
        return result;
    }
    for (const key of ["Certs", "OCSPs", "CRLs"]) {
        const list = dss.lookupMaybe(pdf_lib_1.PDFName.of(key), pdf_lib_1.PDFArray);
        for (let index = 0; index < (list?.size() ?? 0); index += 1) {
            const entry = list.get(index);
            if (!(entry instanceof pdf_lib_1.PDFRef)) {
                continue;
            }
            const stream = document.context.lookup(entry);
            if (stream instanceof pdf_lib_1.PDFRawStream) {
                result[key].refs.push(entry);
                result[key].digests.add(digestOf((0, pdf_lib_1.decodePDFRawStream)(stream).decode()));
            }
        }
    }
    return result;
}
/**
 * Adds certificates, OCSP answers and revocation lists to the document
 * security store (/DSS, ISO 32000-2 12.8.4.3), keeping what it already
 * holds. Returns the file unchanged when everything is already there.
 */
async function appendDocumentSecurityStore(bytes, entries) {
    const { allocate, document, trailer } = await loadLatest(bytes);
    const catalog = document.catalog;
    const existing = existingDssEntries(document, catalog.lookupMaybe(pdf_lib_1.PDFName.of("DSS"), pdf_lib_1.PDFDict));
    const objects = [];
    const lists = {
        CRLs: entries.crls,
        Certs: entries.certificates,
        OCSPs: entries.ocsps,
    };
    let added = 0;
    for (const key of ["Certs", "OCSPs", "CRLs"]) {
        for (const data of lists[key]) {
            const digest = digestOf(data);
            if (existing[key].digests.has(digest)) {
                continue;
            }
            const ref = allocate();
            existing[key].digests.add(digest);
            existing[key].refs.push(toPdfRef(ref));
            objects.push({ body: streamBody(data), ref });
            added += 1;
        }
    }
    if (added === 0) {
        return bytes;
    }
    const dssRef = allocate();
    const dss = document.context.obj({ Type: "DSS" });
    for (const key of ["Certs", "OCSPs", "CRLs"]) {
        if (existing[key].refs.length > 0) {
            dss.set(pdf_lib_1.PDFName.of(key), document.context.obj(existing[key].refs));
        }
    }
    objects.push({ body: objectBody(dss), ref: dssRef });
    catalog.set(pdf_lib_1.PDFName.of("DSS"), toPdfRef(dssRef));
    declarePadesExtension(document, catalog);
    objects.push({ body: objectBody(catalog), ref: trailer.root });
    return appendIncrementalUpdate(bytes, objects);
}
/**
 * Names the extension that brought /DSS and document timestamps to PDF 1.7
 * (ESIC level 5), for readers that look for it.
 */
function declarePadesExtension(document, catalog) {
    const esic = document.context.obj({
        BaseVersion: pdf_lib_1.PDFName.of("1.7"),
        ExtensionLevel: 5,
    });
    const extensions = catalog.get(pdf_lib_1.PDFName.of("Extensions"));
    if (extensions instanceof pdf_lib_1.PDFDict) {
        if (!extensions.has(pdf_lib_1.PDFName.of("ESIC"))) {
            extensions.set(pdf_lib_1.PDFName.of("ESIC"), esic);
        }
    }
    else if (!extensions) {
        catalog.set(pdf_lib_1.PDFName.of("Extensions"), document.context.obj({ ESIC: esic }));
    }
}
/**
 * Adds a document timestamp (/DocTimeStamp, ETSI.RFC3161) over the whole
 * file, as PAdES B-LTA puts after the validation data. `timestamp` gets the
 * SHA-256 of the covered bytes and returns the RFC 3161 token for it.
 */
async function appendDocumentTimestamp(bytes, timestamp, { contentsBytes = 16_384 } = {}) {
    const { allocate, document, trailer } = await loadLatest(bytes);
    const catalog = document.catalog;
    const page = document.getPage(0);
    const signatureRef = allocate();
    const fieldRef = allocate();
    const objects = [];
    // Field names must differ; the object number does.
    const fieldName = `SignuDoc archive timestamp ${String(fieldRef.number)}`;
    objects.push({
        body: Buffer.from("<<\n/Type /DocTimeStamp\n/Filter /Adobe.PPKLite\n/SubFilter /ETSI.RFC3161\n" +
            `${signaturePlaceholder(contentsBytes)}\n>>`, "latin1"),
        ref: signatureRef,
    });
    const field = document.context.obj({
        F: 132,
        FT: "Sig",
        P: page.ref,
        Rect: [0, 0, 0, 0],
        Subtype: "Widget",
        T: pdf_lib_1.PDFString.of(fieldName),
        Type: "Annot",
        V: toPdfRef(signatureRef),
    });
    objects.push({ body: objectBody(field), ref: fieldRef });
    // The page lists the widget among its annotations.
    const annots = page.node.get(pdf_lib_1.PDFName.of("Annots"));
    if (annots instanceof pdf_lib_1.PDFRef) {
        const list = document.context.lookup(annots, pdf_lib_1.PDFArray);
        list.push(toPdfRef(fieldRef));
        objects.push({ body: objectBody(list), ref: fromPdfRef(annots) });
    }
    else {
        if (annots instanceof pdf_lib_1.PDFArray) {
            annots.push(toPdfRef(fieldRef));
        }
        else {
            page.node.set(pdf_lib_1.PDFName.of("Annots"), document.context.obj([toPdfRef(fieldRef)]));
        }
        objects.push({ body: objectBody(page.node), ref: fromPdfRef(page.ref) });
    }
    // The form lists the field, and says the file holds signatures.
    const acroFormValue = catalog.get(pdf_lib_1.PDFName.of("AcroForm"));
    const acroForm = acroFormValue instanceof pdf_lib_1.PDFRef
        ? document.context.lookup(acroFormValue, pdf_lib_1.PDFDict)
        : acroFormValue instanceof pdf_lib_1.PDFDict
            ? acroFormValue
            : document.context.obj({ Fields: [] });
    const fieldsValue = acroForm.get(pdf_lib_1.PDFName.of("Fields"));
    if (fieldsValue instanceof pdf_lib_1.PDFRef) {
        const list = document.context.lookup(fieldsValue, pdf_lib_1.PDFArray);
        list.push(toPdfRef(fieldRef));
        objects.push({ body: objectBody(list), ref: fromPdfRef(fieldsValue) });
    }
    else if (fieldsValue instanceof pdf_lib_1.PDFArray) {
        fieldsValue.push(toPdfRef(fieldRef));
    }
    else {
        acroForm.set(pdf_lib_1.PDFName.of("Fields"), document.context.obj([toPdfRef(fieldRef)]));
    }
    const flags = acroForm.lookupMaybe(pdf_lib_1.PDFName.of("SigFlags"), pdf_lib_1.PDFNumber);
    acroForm.set(pdf_lib_1.PDFName.of("SigFlags"), pdf_lib_1.PDFNumber.of((flags?.asNumber() ?? 0) | 3));
    if (acroFormValue instanceof pdf_lib_1.PDFRef) {
        objects.push({
            body: objectBody(acroForm),
            ref: fromPdfRef(acroFormValue),
        });
    }
    else {
        catalog.set(pdf_lib_1.PDFName.of("AcroForm"), acroForm);
    }
    declarePadesExtension(document, catalog);
    objects.push({ body: objectBody(catalog), ref: trailer.root });
    return appendSignedUpdate(bytes, objects, async (ranges) => timestamp(digestOfRanges(ranges)));
}
/** Whether the latest catalog has a document security store. */
async function hasDocumentSecurityStore(bytes) {
    const document = await pdf_lib_1.PDFDocument.load(bytes, { updateMetadata: false });
    return Boolean(document.catalog.lookupMaybe(pdf_lib_1.PDFName.of("DSS"), pdf_lib_1.PDFDict));
}
