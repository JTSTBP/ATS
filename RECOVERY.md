# ATS data recovery

## Everyday operations

* Supervisors can reopen an assigned rejected or dropped candidate from the board or archive on an open requirement. Enter a reason. The candidate returns to New. Prior interview history is kept.
* The Super Admin opens Candidates → Recovery to restore deleted profiles, roll back a saved version and review recovery actions. Switch to Candidate sourcing for outreach profiles. Restore the profile before restoring a field. Check the original recruiter, requirement and duplicates. Restart outreach manually only after review.
* The Super Admin sets the minimum retention in Reports, alerts & recovery. Zero keeps copies indefinitely. Expired copies remain until individually confirmed with a reason and PURGE. Erasure affects only that copy. Files, other records, recovery history and backups have separate lifecycles.
* Recovery needs transaction support on each MongoDB deployment. Record versions reference existing files. Keep object keys unique, prevent premature object expiration and enable storage versioning. Files already deleted outside the ATS need an older backup.

## Server setup

1. Use a private persistent volume outside the application and web roots. Set ATS_BACKUP_DIR to its absolute path. Restrict filesystem access to the service account. Never use ephemeral deployment storage.
2. Generate a random 32-byte key with a secret manager and store its base64 representation in ATS_BACKUP_KEY. Keep a separate offline escrow copy. Do not commit the key or expose it to the browser. Retain earlier keys for older backups.
3. Confirm primary and sourcing connections and storage access. Backups include ordinary MongoDB collections, indexes, local Backend/uploads and the entire configured S3 or R2 bucket when credentials are present. Use a dedicated ATS bucket with list and read access. Without credentials, remote file contents are omitted. External links, provider settings, environment secrets and MongoDB users are outside the archive.
4. Restart the API. Use Back up now and refresh to check the result. Verify the archive and rehearse restoration before relying on it. Set ATS_DAILY_BACKUP=true on one continuously running instance to check after one minute and hourly thereafter for a backup older than 24 hours. Monitor failures, free space and backup age independently. Copy verified archives offsite. There is no automatic pruning.
5. These are logical exports across multiple resources. Schedule quiet periods and use provider snapshots for point-in-time recovery.

## Isolated restore drill

Use a trusted offline worker with Backend dependencies installed. Set the backup directory and matching key in its environment. In Backend run `node restoreBackup.js <archive-name.vault>`. Verify source coverage, document and file counts and the cloud flag.

Set ATS_RESTORE_URI to a separate test MongoDB deployment with no production access. Set ATS_RESTORE_DIR to an existing private parent directory. Run `node restoreBackup.js <archive-name.vault> --restore`. This creates empty timestamped jt_restore databases and a new file directory. Keep workers and outbound email off. Inspect counts, indexes, sample profiles and file integrity. Remap storage references in the isolated copy before testing downloads. If interrupted, quarantine partial output and start fresh. Production cutover requires a separate reviewed plan.
