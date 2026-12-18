// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.carriesSignature = carriesSignature;
exports.loadSourceDocument = loadSourceDocument;
exports.keepsSignatures = keepsSignatures;
exports.flattenFormUnlessSigned = flattenFormUnlessSigned;
exports.saveDocument = saveDocument;
const pdf_lib_1 = require("pdf-lib");
const pdf_form_appearances_ts_1 = require("./pdf-form-appearances.js");
const pdf_incremental_ts_1 = require("./pdf-incremental.js");
const signedSources = new WeakMap();
/** Whether the file carries a digital signature or a document timestamp. */
function carriesSignature(bytes) {
    return (0, pdf_incremental_ts_1.hasSignature)(bytes);
}
/**
 * Loads a source PDF to be stamped and sealed. One that carries a signature
 * is remembered, so that `saveDocument` appends to its bytes.
 */
async function loadSourceDocument(bytes, { updateMetadata = true } = {}) {
    if (!carriesSignature(bytes)) {
        return pdf_lib_1.PDFDocument.load(bytes, { updateMetadata });
    }
    let trailer;
    try {
        trailer = (0, pdf_incremental_ts_1.readTrailer)(bytes);
    }
    catch (error) {
        if (!(error instanceof pdf_incremental_ts_1.PdfUpdateError)) {
            throw error;
        }
        // Nothing can be appended to a file whose end this cannot read. It is
        // saved as a new file, as every source was before, and its signature
        // does not survive that.
        console.warn(`[pdf] A signature in the source PDF will not stay valid: ${error.message}`);
        return pdf_lib_1.PDFDocument.load(bytes, { updateMetadata });
    }
    // Loaded without touching its metadata: the update holds only what the
    // stamps and the seal change.
    const document = await pdf_lib_1.PDFDocument.load(bytes, { updateMetadata: false });
    (0, pdf_incremental_ts_1.reserveObjectNumbers)(document, trailer);
    signedSources.set(document, {
        bytes,
        before: (0, pdf_incremental_ts_1.snapshot)(document),
        root: pdf_lib_1.PDFRef.of(trailer.root.number, trailer.root.generation),
    });
    return document;
}
/** Whether `loadSourceDocument` kept this document's signatures. */
function keepsSignatures(document) {
    return signedSources.has(document);
}
/**
 * Flattens the document's form for the final locked view, unless a
 * signature in the source is being kept: that signature's field would be
 * flattened away with the rest, leaving the signature in the file but no
 * longer part of the document.
 */
function flattenFormUnlessSigned(document) {
    if (keepsSignatures(document)) {
        return;
    }
    try {
        (0, pdf_form_appearances_ts_1.labelFieldAppearanceStreams)(document);
        document.getForm().flatten();
    }
    catch {
        // Many source PDFs have no AcroForm. Stamping still produces the final locked view.
    }
}
/**
 * The document as a PDF file. One loaded from a signed source is the
 * source's own bytes followed by everything that changed since; any other
 * is saved whole.
 */
async function saveDocument(document) {
    const origin = signedSources.get(document);
    if (!origin) {
        return document.save({ useObjectStreams: false });
    }
    // Embeds what is still waiting to be embedded (fonts), so it is counted.
    await document.flush();
    return (0, pdf_incremental_ts_1.appendIncrementalUpdate)(origin.bytes, (0, pdf_incremental_ts_1.changedObjects)(document, origin.before, origin.root));
}
