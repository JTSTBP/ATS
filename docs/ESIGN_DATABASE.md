# Persistence and recovery

The original MONGO_URI remains the default connection. Only User, Client and CandidatesByJob lookups touch primary data. The secondary pool prefers SOURCING_MONGO_URI over SECONDARY_MONGO_URI. Keep the existing database name in its URI or set SOURCING_DB_NAME explicitly. Do not rename an existing sourcing database. E-Signature uses a cached useDb handle on the same secondary client. Missing secondary URI, primary host match, reserved database names, sourcing-name collision and standalone servers block signing. Host checks alone cannot establish account ownership. Check the Atlas project and ACLs before enabling.

| Collection | Contents and indexes beyond unique _id |
|---|---|
| esign_documents | Encrypted snapshot, signers, sessions, answers, fields, file references. Unique number and request, status/expiry, creation, party/creation, invitation hash array |
| esign_files | AES-256-GCM protected BSON binary, digest, document index |
| esign_events | Append-only application events, unique document/sequence and time index. Per-document proofs chained with HMAC. Settings events separately authenticated by encryption |
| esign_jobs | Email, reminders and PDF completion. State/due, document/kind indexes. Lease, attempts, provider acceptance, encrypted work item |
| esign_templates | Family/version unique, immutable content and positions, mutable archive flag |
| esign_verifications | Hashed reference ID, digest, document ID, public certificate |
| esign_limits | Keyed rate and cooldown buckets with TTL on until |
| esign_settings | Encrypted configuration and worker heartbeat |
| esign_counters | Atomic sequence per document prefix and UTC year |
| esign_reads | Last read time per user |

The aggregate version must match for edits. Transactional history validates prior proofs, count and current head on history reads and completion. Numbering and outbox writes share the document transaction. There is no distributed transaction with the primary ATS. Network sends are outside Mongo transactions. Approved metadata and routing identifiers including recipient emails remain visible to database administrators. Use database encryption and narrowly scoped access.

Back up all collections together using encrypted point-in-time snapshots. Back up data and audit keys separately under independent access controls. Preserve the public signing history and document past key versions. Before restore disable workers, restore to an isolated replica set, verify event chains, unique indexes, counters, files and certificates. Reconcile queued mail with provider IDs and accepted jobs before resuming. Do not replay old invitations blindly. An independent immutable copy or anchor is needed against malicious database rollback. Retention is descriptive only. Never drop original records during rollback.
