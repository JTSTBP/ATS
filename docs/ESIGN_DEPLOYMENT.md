# Staging and deployment

Status: production blocked. No production rollout, secrets, database changes or invitation dispatch are authorized by this guide.

Use Node 24 and npm ci separately under Backend and Frontend. Keep both feature flags off until the test environment has isolated data. The signing process initializes collections and polls jobs at startup when enabled. Do not point it at a real cluster during validation.

| Backend setting | Value or purpose |
|---|---|
| ESIGN_ENABLED | false by default. true mounts signing routes and starts the worker |
| MONGO_URI, JWT_SECRET | Existing ATS primary connection and JWT signing secret. Use isolated equivalents for staging |
| SOURCING_MONGO_URI or SECONDARY_MONGO_URI | Existing secondary pool. First name has priority. Never reuse the primary host |
| SOURCING_DB_NAME | Preserve the current URI database unless changing it deliberately |
| ESIGN_DB_NAME | jobs_territory_esign on the same secondary account, distinct from sourcing |
| ESIGN_DATA_KEY, ESIGN_AUDIT_KEY | Two different random 32-byte values encoded in Base64, stored in a secret manager. No automatic rotation |
| ESIGN_TIMEZONE | Asia/Kolkata default |
| ESIGN_PUBLIC_BASE_URL | HTTPS origin without trailing slash for invitations |
| ESIGN_FROM, ESIGN_RESEND_KEY | Dedicated verified company sender and restricted provider key |
| ESIGN_P12_PATH, ESIGN_P12_PASSWORD | Protected PKCS#12 with RSA private key and signing chain, provisioned outside Git |
| ESIGN_OPENSSL | Trusted absolute path to OpenSSL 3, defaults to openssl |
| ESIGN_TRUSTED_PROXIES | Exact comma-separated proxy IPs or CIDRs. Empty trusts none. Restrict direct ingress and overwrite forwarded headers at the edge |
| FRONTEND_URL | Existing approved ATS CORS origins |

Set VITE_ESIGN_ENABLED=true and VITE_BACKEND_URL to the API origin or empty for same-origin routing, then build with CI=true npm run build. Never put a backend credential in a VITE variable. Use SPA fallbacks for /Admin/esign, /sign and /verify. Strip sensitive logs. Only serve over HTTPS with strict proxy configuration. Production HTTP requests fail closed.

Use a replica set with transaction rights, index and collection creation during provisioning, database encryption, private network ACLs, independent backups and a secure temporary volume. Require external retention, malware inspection, key controls and scope review. Authenticate an enabled Admin in staging. Confirm health, the configured database name, the worker heartbeat, authorized signers, sender, approved consent and recipient isolation. Test provider integration using only an approved sink. Confirm no overlap with other email jobs.

To pause operations turn the module off in settings, drain in-flight requests and stop signing workers. To roll back disable the backend and frontend flags and redeploy the previous build. Keep both databases, sealed files, settings, indexes and keys intact. On failure review attention items and event history. Never blindly reset leases or resend after acceptance. Expired job leases are reclaimable and five failed attempts stop automatic retries. Finalization failures require controlled recovery with an operator and independent integrity review. Follow ESIGN_DATABASE.md for backup and recovery.

Production approvals include security, compliance and legal review, monitoring, provider validation, full application regression testing, recovery and load testing. See ESIGN_TEST_REPORT.md for remaining work.
