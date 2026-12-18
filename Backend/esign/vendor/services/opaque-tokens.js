// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashOpaqueToken = hashOpaqueToken;
exports.issueOpaqueToken = issueOpaqueToken;
const node_crypto_1 = require("node:crypto");
function hashOpaqueToken(token) {
    return (0, node_crypto_1.createHash)("sha256").update(token).digest("hex");
}
function issueOpaqueToken({ expiresInSeconds, issuedAt = Math.floor(Date.now() / 1000), }) {
    const token = (0, node_crypto_1.randomBytes)(32).toString("base64url");
    return {
        exp: issuedAt + expiresInSeconds,
        iat: issuedAt,
        token,
        tokenHash: hashOpaqueToken(token),
    };
}
