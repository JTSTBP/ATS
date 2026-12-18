// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
// A small DER reader and writer, for the parts of certificates, timestamp
// tokens, OCSP answers and revocation lists that sealing needs to look at.
//
// It works on byte offsets into the original buffer, so a certificate or a
// token can be passed on byte for byte, which keeps its signature intact.
// Only definite lengths and single-byte tags are read, which is all DER
// (and every structure handled here) uses.
Object.defineProperty(exports, "__esModule", { value: true });
exports.der = exports.DerError = exports.TAG = void 0;
exports.contextTag = contextTag;
exports.readTlv = readTlv;
exports.children = children;
exports.elementBytes = elementBytes;
exports.contentBytes = contentBytes;
exports.expectTag = expectTag;
exports.decodeOid = decodeOid;
exports.readOid = readOid;
exports.readTime = readTime;
exports.encode = encode;
exports.encodeOid = encodeOid;
exports.encodeUnsignedInteger = encodeUnsignedInteger;
exports.encodeSmallInteger = encodeSmallInteger;
exports.algorithm = algorithm;
exports.TAG = {
    bitString: 0x03,
    boolean: 0x01,
    enumerated: 0x0a,
    generalizedTime: 0x18,
    integer: 0x02,
    null: 0x05,
    octetString: 0x04,
    oid: 0x06,
    sequence: 0x30,
    set: 0x31,
    utcTime: 0x17,
};
/** The identifier byte of a context-specific tag, [n]. */
function contextTag(number, constructed = true) {
    return 0x80 | (constructed ? 0x20 : 0) | number;
}
class DerError extends Error {
    constructor(message) {
        super(message);
        this.name = "DerError";
    }
}
exports.DerError = DerError;
function readTlv(bytes, offset = 0, limit = bytes.length) {
    if (offset + 2 > limit) {
        throw new DerError("The data ends inside an element.");
    }
    const tag = bytes[offset];
    if ((tag & 0x1f) === 0x1f) {
        throw new DerError("Multi-byte tags are not supported.");
    }
    const first = bytes[offset + 1];
    let length;
    let headerLength;
    if (first < 0x80) {
        length = first;
        headerLength = 2;
    }
    else {
        const count = first & 0x7f;
        if (count === 0 || count > 4) {
            throw new DerError("Indefinite or oversized lengths are not supported.");
        }
        if (offset + 2 + count > limit) {
            throw new DerError("The data ends inside a length.");
        }
        length = 0;
        for (let index = 0; index < count; index += 1) {
            length = length * 256 + bytes[offset + 2 + index];
        }
        headerLength = 2 + count;
    }
    const contentStart = offset + headerLength;
    const end = contentStart + length;
    if (end > limit) {
        throw new DerError("An element is longer than the data holding it.");
    }
    return { contentStart, end, start: offset, tag };
}
/** The elements directly inside a constructed element. */
function children(bytes, parent) {
    const items = [];
    let offset = parent.contentStart;
    while (offset < parent.end) {
        const item = readTlv(bytes, offset, parent.end);
        items.push(item);
        offset = item.end;
    }
    return items;
}
/** The whole element, tag and length included. */
function elementBytes(bytes, tlv) {
    return Buffer.from(bytes.subarray(tlv.start, tlv.end));
}
function contentBytes(bytes, tlv) {
    return Buffer.from(bytes.subarray(tlv.contentStart, tlv.end));
}
function expectTag(tlv, tag, what) {
    if (!tlv || tlv.tag !== tag) {
        throw new DerError(`Expected ${what}.`);
    }
    return tlv;
}
function decodeOid(content) {
    const parts = [];
    let value = 0;
    for (const byte of content) {
        value = value * 128 + (byte & 0x7f);
        if ((byte & 0x80) === 0) {
            if (parts.length === 0) {
                const first = value < 80 ? Math.floor(value / 40) : 2;
                parts.push(first, value - first * 40);
            }
            else {
                parts.push(value);
            }
            value = 0;
        }
    }
    return parts.join(".");
}
function readOid(bytes, tlv) {
    return decodeOid(contentBytes(bytes, expectTag(tlv, exports.TAG.oid, "an OID")));
}
/** A UTCTime or GeneralizedTime, as a date. */
function readTime(bytes, tlv) {
    const text = contentBytes(bytes, tlv).toString("latin1");
    const match = tlv.tag === exports.TAG.utcTime
        ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(text)
        : tlv.tag === exports.TAG.generalizedTime
            ? /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(text)
            : null;
    if (!match) {
        throw new DerError("Expected a time.");
    }
    let year = Number(match[1]);
    if (tlv.tag === exports.TAG.utcTime) {
        year += year < 50 ? 2000 : 1900;
    }
    return new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] ?? "0")));
}
// --- Writing -------------------------------------------------------------
function encodeLength(length) {
    if (length < 0x80) {
        return Buffer.from([length]);
    }
    const bytes = [];
    let rest = length;
    while (rest > 0) {
        bytes.unshift(rest & 0xff);
        rest = Math.floor(rest / 256);
    }
    return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function encode(tag, ...content) {
    const body = Buffer.concat(content);
    return Buffer.concat([Buffer.from([tag]), encodeLength(body.length), body]);
}
function encodeOid(value) {
    const parts = value.split(".").map(Number);
    const numbers = [parts[0] * 40 + parts[1], ...parts.slice(2)];
    const bytes = [];
    for (const number of numbers) {
        const chunk = [number & 0x7f];
        let rest = Math.floor(number / 128);
        while (rest > 0) {
            chunk.unshift((rest & 0x7f) | 0x80);
            rest = Math.floor(rest / 128);
        }
        bytes.push(...chunk);
    }
    return encode(exports.TAG.oid, Buffer.from(bytes));
}
/** An INTEGER from unsigned big-endian bytes. */
function encodeUnsignedInteger(value) {
    let start = 0;
    while (start < value.length - 1 && value[start] === 0) {
        start += 1;
    }
    const trimmed = Buffer.from(value.subarray(start));
    return encode(exports.TAG.integer, trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : trimmed);
}
function encodeSmallInteger(value) {
    const bytes = [];
    let rest = value;
    do {
        bytes.unshift(rest & 0xff);
        rest = Math.floor(rest / 256);
    } while (rest > 0);
    if (bytes[0] & 0x80) {
        bytes.unshift(0);
    }
    return encode(exports.TAG.integer, Buffer.from(bytes));
}
exports.der = {
    null: () => Buffer.from([exports.TAG.null, 0]),
    octets: (value) => encode(exports.TAG.octetString, value),
    oid: encodeOid,
    sequence: (...items) => encode(exports.TAG.sequence, ...items),
    set: (...items) => encode(exports.TAG.set, ...items),
};
/** An AlgorithmIdentifier with NULL parameters, as hash algorithms use. */
function algorithm(oid) {
    return exports.der.sequence(exports.der.oid(oid), exports.der.null());
}
