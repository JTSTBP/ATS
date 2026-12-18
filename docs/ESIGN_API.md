# E-Signature API

Prefix /api/esign. Disabled unless ESIGN_ENABLED=true. Internal requests use the existing Authorization Bearer JWT. The UI uses no ambient cookies. JSON except for the upload and PDF responses. See Backend/esign/routes.js and Frontend/src/esign/api.ts for concrete request and response shapes.

| Method and relative path | Contract |
|---|---|
| GET /documents | Returns items, total and filtered aggregate counts. Page starts at 1, 20 per page. Params page, order (oldest/newest), archived, search, party (ATS ID), from, to (exclusive), filter (status, Offer, Agreement, pending, attention, upcoming, counter, overdue). Dashboard shares this endpoint. |
| POST /documents | Idempotency-Key required. type Offer or Agreement, title, optional party {kind,id}, values dictionary, template ID, content, expires, signers and fields. Returns draft with version. |
| GET /documents/:id | Full staff view without OTP, session credentials or stored signature answers |
| PATCH /documents/:id | Save reviewed values, ordered signers and normalized fields. Draft only |
| POST /documents/:id/upload | Raw application/pdf up to 6 MiB. Replaces draft reference and clears placements |
| POST /documents/:id/send | confirm true and digest matching the preview |
| POST /documents/:id/remind | email of an invited, active signer |
| POST /documents/:id/cancel | Admin or authorized Finance only |
| POST /documents/:id/duplicate | Idempotency-Key required. New number and version lineage |
| POST /documents/:id/archive | Toggle archive for inactive records |
| GET /documents/:id/events | Verified document activity |
| GET /documents/:id/original, /signed, /certificate | Authorized PDF attachment. Signed variants require completion and seal verification |
| GET /contacts | kind employee, candidate or client and q (2–65 chars). Returns up to 15 projected records |
| GET /templates | Up to 150 active versions |
| POST /templates | doc, title and optional family. Append version from prepared draft |
| POST /templates/:id/archive | Retire one version |
| GET /notifications, POST /notifications/read | Latest events and account-specific read watermark |
| GET /health | Signing database, storage type, most recent worker heartbeat |
| GET or PATCH /settings | Admin only. Replace editable settings using the GET shape |
| GET /audit-logs | Admin only. Up to 40 events with optional offset |

Use If-Match with the current integer version for draft edits, upload and document actions. Re-read after concurrent changes. Use stable unique creation keys on retries. A repeated create can return the existing record. Concurrent conflicts may return 409. Explicit confirmation is required for send.

A signer has name, email, company flag and positive signingStep. Fields use unique id, zero-based page and owner, x/y/w/h in displayed-page fractions, type and required. Signing steps must not decrease. All signers need a required Signature.

## Public protocol

Use JSON POST only. The frontend takes a 43-character random link from /sign#fragment and removes the fragment. Pass link in request bodies, never query strings. No existing ATS credentials are required or accepted as proof.

1. /public/request-otp accepts link. /public/verify-otp accepts link and code. Returns a short-lived session, reviewed document digest, instructions, consent and assigned fields.
2. /public/pdf takes link and session. Check the PDF SHA-256 matches the digest before proceeding.
3. /public/consent requires link, session, digest and accept true. /public/complete takes those credentials, digest, intent true and answers keyed by assigned field ID. A drawing is a bounded array of normalized x, y, stroke-start triples. Alternatively /public/decline takes link and session.
4. /public/verify accepts reference and digest. Only a boolean validity result is disclosed on normal verification. A verification service failure is not proof of a valid file.

Invalid inputs can return 400, 401, 403, 404, 409, 413 or 429. Infrastructure and unclassified errors return 503. Configure the proxy to exclude all bodies, authorization headers and fragments from logs.
