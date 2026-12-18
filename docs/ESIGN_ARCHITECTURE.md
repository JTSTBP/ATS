# Signing architecture

Status: feature branch for isolated review. See [compatibility decisions](ESIGN_COMPATIBILITY.md), [test report](ESIGN_TEST_REPORT.md) and [deployment gates](ESIGN_DEPLOYMENT.md).

The Admin layout hosts Finance and Admin. Vite lazy-loads the workspace under /Admin/esign. Browser-router fallback must serve index.html on /sign and /verify. These routes bypass the provider tree. An invitation fragment is immediately removed from browser history. External fetch calls use neither employee headers nor cookies.

A document is the envelope aggregate. Mongo transactions replace SQL locks and related table writes. The draft stores mutable values and normalized field rectangles. The send transition freezes the reviewed PDF, template reference, recipients, company signer approval, order, consent language, expiration and reminder intervals. Company approval means an administrator has allowed the address. The identified recipient must still sign. A later duplicate references its predecessor. No source ATS record is updated.

Draft → Sent → Viewed → Awaiting Signature → Partially Signed → Finalizing → Completed. Parallel completion can skip intermediate states. Prepared is a draft with a generated PDF, not an independent state. Verification-pending and verified derive from timestamps. Decline, cancellation and expiry invalidate signing sessions. Failed finalization is separated from a completed document. The worker creates the PDF, seal, evidence certificate and verification record before committing completion. Input references are never overwritten in the object store.

PDF.js renders the shown page. Rectangles use the displayed crop area's top-left origin and fractions of its size. SignuDoc geometry maps to PDF coordinates, including quarter turns. All approved values are drawn into page content. Existing form fields and digitally signed originals are rejected. The renderer verifies a company CMS seal via OpenSSL against the configured leaf certificate. It does not establish certificate trust, check revocation or validate a regulated identity.

The jobs collection is the transactional outbox. The same backend runs a five-second polling loop only when enabled. Leases support restart recovery. Finalization and mail are asynchronous. Draft rendering is synchronous. New signing mail uses explicitly configured Resend credentials following the ATS provider choice with a dedicated idempotency header, separate from recruiter credentials. Notification history comes from the signing event store. No campaign records or credentials are reused.

The ATS shared upload middleware permits public local files and is intentionally excluded. Binary objects remain private on the second account, encrypted independently by the app. No endpoint serves files by arbitrary object key. See [storage](ESIGN_DATABASE.md).
