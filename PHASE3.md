# Recruitment operations

## Where to work

- Dashboard → Work planner displays due work for the signed-in team. Open a row to complete a manual task, add a follow-up, or record the next step. Repeating tasks advance from their previous due date. Mentions appear in the recipient’s planner when they have access to that record.
- Requirements → Requirement health → Open records ownership, backup, difficulty, briefing, daily submission target and commitments. Acknowledgement is per recruiter. Pause and resume change planning age only. Admins can reopen and copy jobs. Copies retain team assignments and omit uploaded JD files.
- Candidates → Notes & actions records corrections, resubmissions, comments, private notes, offer progress, retention checks and replacement requests. A private note is visible only to its author. The existing candidate status remains authoritative. Enter rejection reasons there. Use Joining & replacements to monitor selected, joined and dropped candidates.
- Clients → Client ownership lets an Admin assign a coordinator, backup and replacement period. Only clients with visible requirements are included. For an approved full-day absence the planner uses an available backup coordinator. The assignment grants access to shared candidate names and feedback for that client. It does not grant financial permissions. Client feedback escalates at 24, 48, 72 and 96 elapsed hours. Recording feedback closes the planner item. Update the official candidate stage separately.
- Replacement requested precedes Replacement approved. Admin approval creates an open one-position job with the original team. Enter the new job title in the form. Review assignments and closure date. Each original candidate has one replacement job.
- Manage Users → Targets & coaching sets a monthly selection goal for each recruiter, initially five. Daily quality credits approvals to upload date. Reports → Targets & coaching uses recorded event dates. Sundays and configured holidays are excluded. Forecasts are estimates. Older missing history cannot be inferred.
- The extra recruiter estimate uses three active profiles per outstanding position and the daily submission goal as a capacity assumption. It does not account for time split across requirements. Recruiter upload estimates use historical conversion from the 30–120 day cohort. Review small samples before making staffing decisions.
- Candidate Sourcing includes a consent control. Declined contact suppresses the recorded email across recruiters, and blocks WhatsApp sends from that sourcing record. An Admin must review a reversal. Recording later consent does not clear email suppression. Manual calls and third-party sites remain outside this enforcement.
- Work planner and interview escalation counts are separate. A candidate may have multiple outstanding activities. Sourcing conversion uses uploaded candidates with a recorded source, not all outbound contacts.

## Revenue and permissions

Configure ATS_SUPER_ADMIN_ID in the backend runtime to the verified owner's existing MongoDB user ID. This must be an active Admin. The local value is stored in the ignored backend environment file. It will not travel with a Git push. Set it before rollout. A missing owner setting locks business access.

Only that account can open Finance, Statements Upload and Return Invoices, see client fee terms, edit forecast inputs, or grant access. In Manage Users → Super Admin → Revenue permissions, check the exact email before granting read access. Readers see company-wide billed revenue, recorded payments, client, recruiter and reporting lead breakdowns on Dashboard → Revenue & business tracking. They cannot delegate, edit financial data, or view the private forecast. Revocation blocks subsequent API requests. A previously open page may display already downloaded values until the next permission refresh.

Billed amounts use pre-tax invoice line totals. Payments are the amounts recorded against those invoices. Month filters use invoice date. Returns, tax and credit adjustments are not reconciled. The private forecast excludes already invoiced placements. Enter annual CTC in rupees and expected payment terms. Fee estimates use current client terms. Changes to a client agreement can change a forecast. Expected payment assumes invoicing on joining.

## Optional email delivery

ATS_DIGEST_USER_IDS is an optional comma-separated allowlist of active ATS account IDs. Leave unset to prevent automated operational email. The backend checks during the 9 a.m. IST hour on working days. The digest contains scoped task counts, feedback counts, risk and recruiter targets. The first working day of each week adds prior-week upload quality, and the first working day of a month adds prior-month targets and outcomes. It contains no revenue information. It relies on the existing mail configuration and a running backend. Send attempts are claimed once per user and day. Failed attempts require review.

Before deployment verify the owner account, test a separate Admin session, review client assignments and backup coverage, and check alert and report load with representative data.
