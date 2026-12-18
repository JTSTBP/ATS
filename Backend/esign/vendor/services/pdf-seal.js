// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SEAL_TEST_OIDS = exports.PdfSealError = void 0;
exports.sha256Hex = sha256Hex;
exports.buildCadesSignature = buildCadesSignature;
exports.requestDocumentTimestamp = requestDocumentTimestamp;
exports.pdfLiteralText = pdfLiteralText;
exports.prepareSealedPdf = prepareSealedPdf;
exports.fillSealSignature = fillSealSignature;
exports.saveSealedPdf = saveSealedPdf;
exports.isReadableCertificatePem = isReadableCertificatePem;
exports.createSelfSignedSealIdentity = createSelfSignedSealIdentity;
exports.sealIdentityFromPkcs12 = sealIdentityFromPkcs12;
const node_crypto_1 = require("node:crypto");
const placeholder_pdf_lib_1 = require("@signpdf/placeholder-pdf-lib");
const utils_1 = require("@signpdf/utils");
const node_forge_1 = __importDefault(require("node-forge"));
const pdf_lib_1 = require("pdf-lib");
const text_truncate_ts_1 = require("../text-truncate.js");
const der_ts_1 = require("./der.js");
const pdf_signed_source_ts_1 = require("./pdf-signed-source.js");
// A PAdES baseline (B-B, or B-T with a timestamp) seal on a finished PDF.
//
// The seal is a CMS signature over the whole file, made with this install's
// own key. Any PDF reader then shows whether the file was changed after it
// was sealed. With the install's self-made certificate a reader reports the
// signer's identity as unknown, but still reports the document as unchanged;
// an organization that wants its name verified can supply a certificate from
// a certificate authority instead (SEAL_P12_BASE64).
const asn1 = node_forge_1.default.asn1;
const OID = {
    contentType: "1.2.840.113549.1.9.3",
    data: "1.2.840.113549.1.7.1",
    messageDigest: "1.2.840.113549.1.9.4",
    rsaEncryption: "1.2.840.113549.1.1.1",
    sha256: "2.16.840.1.101.3.4.2.1",
    sha256WithRsa: "1.2.840.113549.1.1.11",
    signedData: "1.2.840.113549.1.7.2",
    signingCertificateV2: "1.2.840.113549.1.9.16.2.47",
    timeStampToken: "1.2.840.113549.1.9.16.2.14",
    tstInfo: "1.2.840.113549.1.9.16.1.4",
};
// Room for the CMS structure, a certificate chain and a timestamp token.
const SIGNATURE_PLACEHOLDER_BYTES = 24_576;
const TIMESTAMP_TIMEOUT_MS = 10_000;
class PdfSealError extends Error {
    constructor(message, options) {
        super(message, options);
        this.name = "PdfSealError";
    }
}
exports.PdfSealError = PdfSealError;
function sha256Hex(bytes) {
    return (0, node_crypto_1.createHash)("sha256").update(bytes).digest("hex");
}
function digestOf(content) {
    const hash = (0, node_crypto_1.createHash)("sha256");
    for (const part of content instanceof Uint8Array ? [content] : content) {
        hash.update(part);
    }
    return hash.digest();
}
/** A Buffer over the same memory, for its string and search methods. */
function bufferView(bytes) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function oid(value) {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(value).getBytes());
}
function seq(values) {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, values);
}
function set(values) {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, values);
}
function octets(binary) {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, binary);
}
function integer(binary) {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, binary);
}
function nullValue() {
    return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, "");
}
function contextTag(tag, values) {
    return asn1.create(asn1.Class.CONTEXT_SPECIFIC, tag, true, values);
}
function attribute(type, value) {
    return seq([oid(type), set([value])]);
}
function toBinary(bytes) {
    return Buffer.from(bytes).toString("binary");
}
function derOf(value) {
    return asn1.toDer(value).getBytes();
}
/** Builds the detached CMS SignedData that goes into the PDF. */
/** The issuer Name exactly as encoded in the certificate (RFC 5280 4.1). */
function certificateIssuerAsn1(certificate) {
    const tbs = certificate.value[0];
    const fields = tbs.value;
    // [0] version is optional; after it come serial, signature, issuer.
    const offset = fields[0].tagClass === node_forge_1.default.asn1.Class.CONTEXT_SPECIFIC ? 1 : 0;
    return fields[offset + 2];
}
async function buildCadesSignature(content, identity, { timestampUrl } = {}) {
    if (identity.certificateChainPem.length === 0) {
        throw new PdfSealError("The seal identity has no certificate.");
    }
    // The certificates as they were issued, byte for byte. Re-encoding them
    // through forge's parsed form can change non-ASCII names, which would
    // break both the certificate and the issuer match below.
    const certificateAsn1s = identity.certificateChainPem.map((pem) => node_forge_1.default.asn1.fromDer(node_forge_1.default.pem.decode(pem)[0].body));
    const signingCertificateAsn1 = certificateAsn1s[0];
    const signingCertificate = node_forge_1.default.pki.certificateFromAsn1(signingCertificateAsn1);
    const signingCertificateDer = derOf(signingCertificateAsn1);
    const contentDigest = digestOf(content);
    const certificateDigest = (0, node_crypto_1.createHash)("sha256")
        .update(Buffer.from(signingCertificateDer, "binary"))
        .digest();
    const signedAttributes = [
        attribute(OID.contentType, oid(OID.data)),
        attribute(OID.messageDigest, octets(contentDigest.toString("binary"))),
        // ESSCertIDv2 with the default hash (SHA-256), so no algorithm is named.
        attribute(OID.signingCertificateV2, seq([seq([seq([octets(certificateDigest.toString("binary"))])])])),
    ];
    // The signature covers the attributes encoded as a SET (RFC 5652 5.4).
    const signedAttributesDer = derOf(set(signedAttributes));
    const signer = (0, node_crypto_1.createSign)("sha256");
    signer.update(Buffer.from(signedAttributesDer, "binary"));
    const signatureValue = signer.sign(identity.privateKeyPem);
    const unsignedAttributes = [];
    if (timestampUrl) {
        const token = await requestTimestampToken(signatureValue, timestampUrl);
        unsignedAttributes.push(attribute(OID.timeStampToken, token));
    }
    const issuerAndSerial = seq([
        certificateIssuerAsn1(signingCertificateAsn1),
        integer(node_forge_1.default.util.hexToBytes(signingCertificate.serialNumber)),
    ]);
    const signerInfo = seq([
        integer(String.fromCharCode(1)),
        issuerAndSerial,
        seq([oid(OID.sha256), nullValue()]),
        contextTag(0, signedAttributes),
        seq([oid(OID.sha256WithRsa), nullValue()]),
        octets(signatureValue.toString("binary")),
        ...(unsignedAttributes.length > 0
            ? [contextTag(1, unsignedAttributes)]
            : []),
    ]);
    const signedData = seq([
        integer(String.fromCharCode(1)),
        set([seq([oid(OID.sha256), nullValue()])]),
        seq([oid(OID.data)]),
        contextTag(0, certificateAsn1s),
        set([signerInfo]),
    ]);
    const contentInfo = seq([oid(OID.signedData), contextTag(0, [signedData])]);
    return new Uint8Array(Buffer.from(derOf(contentInfo), "binary"));
}
/**
 * Asks an RFC 3161 service to timestamp the signature value, and returns the
 * token (a CMS ContentInfo) to store beside it.
 */
function stripLeadingZeros(bytes) {
    return bytes.replace(/^\x00+/, "");
}
/**
 * Checks that a token answers this request: its TSTInfo carries the hash of
 * this signature and this request's nonce (RFC 3161 2.4.2). The token's own
 * signature is the time-stamping service's, and PDF readers check it.
 */
function assertTokenMatchesRequest(token, imprint, nonce) {
    try {
        // ContentInfo { contentType, [0] SignedData }
        const signedData = token.value[1].value[0];
        // SignedData { version, digestAlgorithms, encapContentInfo, ... }
        const encapsulated = signedData.value[2];
        const [contentType, explicitContent] = encapsulated.value;
        if (asn1.derToOid(contentType.value) !== OID.tstInfo) {
            throw new Error("not a TSTInfo");
        }
        const octetString = explicitContent.value[0];
        const tstInfo = asn1.fromDer(octetString.value);
        // TSTInfo { version, policy, messageImprint, serialNumber, genTime,
        //           accuracy?, ordering?, nonce?, ... }
        const fields = tstInfo.value;
        const messageImprint = fields[2].value;
        const hashed = messageImprint[1].value;
        const tokenNonce = fields
            .slice(5)
            .find((field) => field.tagClass === asn1.Class.UNIVERSAL &&
            field.type === asn1.Type.INTEGER)?.value;
        if (hashed !== imprint.toString("binary") ||
            tokenNonce === undefined ||
            stripLeadingZeros(tokenNonce) !==
                stripLeadingZeros(nonce.toString("binary"))) {
            throw new Error("imprint or nonce differs");
        }
    }
    catch (error) {
        throw new PdfSealError("The time-stamping service sent a token that does not answer this request.", { cause: error });
    }
}
async function requestTimestampToken(signatureValue, timestampUrl) {
    const imprint = (0, node_crypto_1.createHash)("sha256").update(signatureValue).digest();
    return (await fetchTimestampToken(imprint, timestampUrl)).asn1;
}
/**
 * An RFC 3161 token for a SHA-256 digest, byte for byte as the service sent
 * it, for a document timestamp.
 */
async function requestDocumentTimestamp(digest, timestampUrl) {
    return (await fetchTimestampToken(digest, timestampUrl)).der;
}
async function fetchTimestampToken(imprint, timestampUrl) {
    const nonce = (0, node_crypto_1.randomBytes)(8);
    nonce[0] = nonce[0] & 0x7f;
    const request = seq([
        integer(String.fromCharCode(1)),
        seq([
            seq([oid(OID.sha256), nullValue()]),
            octets(imprint.toString("binary")),
        ]),
        integer(nonce.toString("binary")),
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.BOOLEAN, false, String.fromCharCode(0xff)),
    ]);
    let response;
    try {
        response = await fetch(timestampUrl, {
            body: Buffer.from(derOf(request), "binary"),
            headers: { "content-type": "application/timestamp-query" },
            method: "POST",
            signal: AbortSignal.timeout(TIMESTAMP_TIMEOUT_MS),
        });
    }
    catch (error) {
        throw new PdfSealError("The time-stamping service could not be reached.", {
            cause: error,
        });
    }
    if (!response.ok) {
        throw new PdfSealError(`The time-stamping service answered ${String(response.status)}.`);
    }
    const body = Buffer.from(await response.arrayBuffer());
    let parsed;
    let tokenDer = null;
    try {
        parsed = asn1.fromDer(body.toString("binary"));
        const [, token] = (0, der_ts_1.children)(body, (0, der_ts_1.readTlv)(body));
        tokenDer = token ? (0, der_ts_1.elementBytes)(body, token) : null;
    }
    catch (error) {
        throw new PdfSealError("The time-stamping service sent an unreadable answer.", {
            cause: error,
        });
    }
    // TimeStampResp ::= SEQUENCE { status PKIStatusInfo, timeStampToken OPTIONAL }
    const parts = parsed.value;
    const statusInfo = parts[0]?.value;
    const statusValue = statusInfo?.[0]?.value;
    const status = typeof statusValue === "string"
        ? statusValue.charCodeAt(statusValue.length - 1)
        : -1;
    // 0 = granted, 1 = granted with modifications.
    if ((status !== 0 && status !== 1) || !parts[1] || !tokenDer) {
        throw new PdfSealError("The time-stamping service refused the request.");
    }
    assertTokenMatchesRequest(parts[1], imprint, nonce);
    return { asn1: parts[1], der: tokenDer };
}
/**
 * The placeholder helper reads the form's /Fields and /SigFlags without
 * resolving a reference: an indirect /Fields is replaced by an empty list,
 * dropping every field the document had (a signature made before upload
 * among them). Both are made direct first.
 */
function resolveFormEntries(pdfDocument) {
    const acroForm = pdfDocument.catalog.lookupMaybe(pdf_lib_1.PDFName.of("AcroForm"), pdf_lib_1.PDFDict);
    if (!acroForm) {
        return;
    }
    const fields = acroForm.lookupMaybe(pdf_lib_1.PDFName.of("Fields"), pdf_lib_1.PDFArray);
    if (fields && acroForm.get(pdf_lib_1.PDFName.of("Fields")) !== fields) {
        acroForm.set(pdf_lib_1.PDFName.of("Fields"), fields.clone());
    }
    const flags = acroForm.lookupMaybe(pdf_lib_1.PDFName.of("SigFlags"), pdf_lib_1.PDFNumber);
    if (flags && acroForm.get(pdf_lib_1.PDFName.of("SigFlags")) !== flags) {
        acroForm.set(pdf_lib_1.PDFName.of("SigFlags"), pdf_lib_1.PDFNumber.of(flags.asNumber()));
    }
}
/**
 * The placeholder's field is always named "Signature1". A document someone
 * signed before has a field by that name, and two may not share one, so
 * the seal's takes the first of Signature1, Signature2 and so on that is
 * free. The seal's field is the last in the form's list.
 */
function nameSealField(pdfDocument) {
    const fields = pdfDocument.catalog
        .lookupMaybe(pdf_lib_1.PDFName.of("AcroForm"), pdf_lib_1.PDFDict)
        ?.lookupMaybe(pdf_lib_1.PDFName.of("Fields"), pdf_lib_1.PDFArray);
    if (!fields || fields.size() < 2) {
        return;
    }
    const name = (index) => fields
        .lookupMaybe(index, pdf_lib_1.PDFDict)
        ?.lookupMaybe(pdf_lib_1.PDFName.of("T"), pdf_lib_1.PDFString, pdf_lib_1.PDFHexString)
        ?.decodeText();
    const taken = new Set();
    for (let index = 0; index < fields.size() - 1; index += 1) {
        taken.add(name(index));
    }
    let number = 1;
    while (taken.has(`Signature${String(number)}`)) {
        number += 1;
    }
    fields
        .lookupMaybe(fields.size() - 1, pdf_lib_1.PDFDict)
        ?.set(pdf_lib_1.PDFName.of("T"), pdf_lib_1.PDFString.of(`Signature${String(number)}`));
}
/**
 * A text for @signpdf's placeholder, which wraps what it is given in
 * PDFString.of: that writes the low byte of every character, as it is, between
 * parentheses. A Thai (or any non-Latin-1) name would become unreadable bytes
 * and a ")" in a name would end the string early. So this returns the string's
 * final bytes, one character per byte: plain text with its parentheses and
 * backslashes escaped, or UTF-16BE behind a byte-order mark (the PDF text-string
 * encoding for anything outside ASCII) with the bytes that need it escaped.
 */
function pdfLiteralText(value) {
    const escape = (byte) => byte === 0x28 || byte === 0x29 || byte === 0x5c
        ? `\\${String.fromCharCode(byte)}`
        : byte === 0x0d
            ? "\\r"
            : byte === 0x0a
                ? "\\n"
                : String.fromCharCode(byte);
    const isAscii = /^[\x00-\x7f]*$/.test(value);
    if (isAscii) {
        return Array.from(value, (character) => escape(character.charCodeAt(0))).join("");
    }
    let encoded = "\xfe\xff";
    for (let index = 0; index < value.length; index += 1) {
        const unit = value.charCodeAt(index);
        encoded += escape(unit >> 8) + escape(unit & 0xff);
    }
    return encoded;
}
/**
 * Adds the seal's placeholder to the document, saves it, and writes the
 * byte range the seal will cover into the saved file. Nothing may change
 * the document after this.
 */
async function prepareSealedPdf(pdfDocument, options) {
    resolveFormEntries(pdfDocument);
    (0, placeholder_pdf_lib_1.pdflibAddPlaceholder)({
        appName: "SignuDoc",
        contactInfo: pdfLiteralText(options.contactInfo ?? ""),
        location: pdfLiteralText(options.location ?? ""),
        name: pdfLiteralText(options.name),
        pdfDoc: pdfDocument,
        reason: pdfLiteralText(options.reason),
        signatureLength: SIGNATURE_PLACEHOLDER_BYTES,
        signingTime: options.signingTime ?? new Date(),
        subFilter: utils_1.SUBFILTER_ETSI_CADES_DETACHED,
    });
    nameSealField(pdfDocument);
    const saved = await (0, pdf_signed_source_ts_1.saveDocument)(pdfDocument);
    // Without its trailing newline, as @signpdf writes a sealed file: the
    // byte range must end exactly at the end of the file.
    const pdf = (0, utils_1.removeTrailingNewLine)(bufferView(saved));
    const { byteRangePlaceholder, byteRangePlaceholderPosition } = (0, utils_1.findByteRange)(pdf);
    if (!byteRangePlaceholder || byteRangePlaceholderPosition === undefined) {
        throw new PdfSealError("The PDF has no seal placeholder.");
    }
    const contentsAt = pdf.indexOf("/Contents ", byteRangePlaceholderPosition + byteRangePlaceholder.length);
    const open = contentsAt === -1 ? -1 : pdf.indexOf("<", contentsAt);
    const close = open === -1 ? -1 : pdf.indexOf(">", open);
    if (close === -1) {
        throw new PdfSealError("The PDF has no slot for its seal.");
    }
    const rangeText = `/ByteRange [${[0, open, close + 1, pdf.length - close - 1].join(" ")}]`;
    if (rangeText.length > byteRangePlaceholder.length) {
        throw new PdfSealError("The PDF is too large to seal.");
    }
    pdf.write(rangeText.padEnd(byteRangePlaceholder.length, " "), byteRangePlaceholderPosition, "latin1");
    const bytes = new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength);
    return {
        bytes,
        signedRanges: [bytes.subarray(0, open), bytes.subarray(close + 1)],
        slot: { close, open },
    };
}
/** Puts the seal's CMS into its slot, in place, and returns the file. */
function fillSealSignature(prepared, cms) {
    const { close, open } = prepared.slot;
    const hex = bufferView(cms).toString("hex");
    if (hex.length > close - open - 1) {
        throw new PdfSealError(`The seal (${String(cms.length)} bytes) does not fit its placeholder.`);
    }
    const pdf = bufferView(prepared.bytes);
    pdf.write(hex, open + 1, "latin1");
    // The rest of the slot is zero padding, as it was.
    pdf.fill("0", open + 1 + hex.length, close, "latin1");
    return prepared.bytes;
}
/**
 * Saves the document with a seal over the whole file. Nothing may change the
 * document after this, or the seal no longer verifies.
 */
async function saveSealedPdf(pdfDocument, identity, options) {
    const prepared = await prepareSealedPdf(pdfDocument, options);
    return fillSealSignature(prepared, await buildCadesSignature(prepared.signedRanges, identity, {
        timestampUrl: options.timestampUrl ?? null,
    }));
}
/**
 * Whether a certificate can be read back. Sealing parses it, so one that
 * cannot be (an older install wrote a Thai name into its own certificate as
 * PrintableString) must be replaced rather than reused.
 */
function isReadableCertificatePem(pem) {
    try {
        node_forge_1.default.pki.certificateFromPem(pem);
        return true;
    }
    catch {
        return false;
    }
}
/**
 * A certificate made and signed by the install itself. It proves only that
 * the holder of this key sealed the file, which is what tamper evidence needs.
 */
function createSelfSignedSealIdentity({ commonName, organization, privateKeyPem, publicKeyPem, validYears = 20, }) {
    const certificate = node_forge_1.default.pki.createCertificate();
    const now = new Date();
    const notAfter = new Date(now);
    notAfter.setUTCFullYear(notAfter.getUTCFullYear() + validYears);
    const serial = (0, node_crypto_1.randomBytes)(16);
    serial[0] = serial[0] & 0x7f;
    certificate.serialNumber = serial.toString("hex");
    certificate.publicKey = node_forge_1.default.pki.publicKeyFromPem(publicKeyPem);
    certificate.validity.notBefore = now;
    certificate.validity.notAfter = notAfter;
    // UTF8String, not forge's default PrintableString, which keeps only the low
    // byte of each character: a Thai name made a certificate that could not be
    // read back at all, and "Łukasz" became "Aukasz".
    // (The typings call this field a Class, but it holds a Type.)
    const utf8 = node_forge_1.default.asn1.Type.UTF8;
    const subject = [
        {
            name: "commonName",
            value: (0, text_truncate_ts_1.truncateToWholeCharacters)(commonName, 64),
            valueTagClass: utf8,
        },
        ...(organization
            ? [
                {
                    name: "organizationName",
                    value: (0, text_truncate_ts_1.truncateToWholeCharacters)(organization, 64),
                    valueTagClass: utf8,
                },
            ]
            : []),
    ];
    certificate.setSubject(subject);
    certificate.setIssuer(subject);
    certificate.setExtensions([
        { cA: false, critical: true, name: "basicConstraints" },
        {
            critical: true,
            digitalSignature: true,
            name: "keyUsage",
            nonRepudiation: true,
        },
        { name: "subjectKeyIdentifier" },
    ]);
    certificate.sign(node_forge_1.default.pki.privateKeyFromPem(privateKeyPem), node_forge_1.default.md.sha256.create());
    const certificatePem = node_forge_1.default.pki.certificateToPem(certificate);
    return {
        certificateChainPem: [certificatePem],
        certificatePem,
        privateKeyPem,
    };
}
/** Reads a PKCS#12 bundle (from a certificate authority) into an identity. */
function sealIdentityFromPkcs12(p12, passphrase) {
    const parsed = node_forge_1.default.pkcs12.pkcs12FromAsn1(asn1.fromDer(toBinary(p12)), false, passphrase);
    const keyBag = parsed.getBags({ bagType: node_forge_1.default.pki.oids.pkcs8ShroudedKeyBag })[node_forge_1.default.pki.oids.pkcs8ShroudedKeyBag]?.[0] ??
        parsed.getBags({ bagType: node_forge_1.default.pki.oids.keyBag })[node_forge_1.default.pki.oids.keyBag]?.[0];
    const certificates = (parsed.getBags({ bagType: node_forge_1.default.pki.oids.certBag })[node_forge_1.default.pki.oids.certBag] ?? [])
        .map((bag) => bag.cert)
        .filter((cert) => Boolean(cert));
    const privateKey = keyBag?.key;
    if (!privateKey || certificates.length === 0) {
        throw new PdfSealError("SEAL_P12_BASE64 must hold one private key and its certificate.");
    }
    const matching = certificates.find((certificate) => {
        const publicKey = certificate.publicKey;
        return (publicKey.n.compareTo(privateKey.n) === 0 &&
            publicKey.e.compareTo(privateKey.e) === 0);
    });
    if (!matching) {
        throw new PdfSealError("No certificate in SEAL_P12_BASE64 matches its private key.");
    }
    return {
        certificateChainPem: [
            matching,
            ...certificates.filter((certificate) => certificate !== matching),
        ].map((certificate) => node_forge_1.default.pki.certificateToPem(certificate)),
        privateKeyPem: node_forge_1.default.pki.privateKeyToPem(privateKey),
    };
}
exports.SEAL_TEST_OIDS = OID;
