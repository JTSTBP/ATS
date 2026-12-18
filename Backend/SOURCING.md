# Candidate Sourcing storage

When SOURCING_MONGO_URI is unset, the ATS uses its existing database. To switch, use a private MongoDB URI with the target database name in Backend/.env or the deployment secret settings. Leave MONGO_URI unchanged. Set the same sourcing URI for all backend and worker instances. A failed connection to the configured database does not redirect writes to the main ATS.

## Cutover

1. Back up the source data and pause all ATS writers and email workers.
2. Copy these collections with their IDs and indexes intact to the empty target database, using MongoDB backup and restore tools.

   sourcedcandidates, calllogs, followups, communications, communicationtemplates, clientemaildispatches, clientemailsequences, emailenrollments

3. Compare counts and check records, especially scheduled messages, enrollments and dispatch history. Missing dispatch history can allow duplicate outreach.
4. Configure SOURCING_MONGO_URI and restart the backend. Verify candidate ownership, requirement titles, pending counts, reports and sequence history before resuming workers. If reverting after new writes, reconcile both databases before switching back.

The shared ATS users, jobs, clients, activity log, suppression list, mailbox settings and converted lineup records stay on the primary connection. Resume files keep their existing storage. The setting does not copy or delete data.
