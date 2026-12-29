# Interview scheduling

## How the team works

1. In Requirements, edit the hiring stages. Keep Profile Shared first. Add each interview round with a unique name. Set mode, duration, panel, candidate preparation, comma-separated scoring criteria and feedback deadline in working hours. Use the same panel email addresses across requirements for conflict detection.
2. After the client shortlists a shared candidate, open Candidates → List view → Interviews. Enter the coordinator. Choose Schedule later to track a pending booking, Book time to reserve a time, or Let candidate choose to offer up to ten options in IST. A panel can see one candidate at a time. Offered options are available to other candidates until booked.
3. Copy the private message, or open an email or WhatsApp draft. Review the recipient before sending. Only send links from an ATS address the candidate can reach. Links expire at the last offered start or after seven days, whichever comes first. Replace invitation link revokes the earlier link.
4. The candidate can confirm one time, request a change or withdraw. The recruiter can record confirmation manually and confirm the panel separately. Calendar downloads and Google Calendar and Outlook shortcuts create independent calendar entries. Update them separately following a reschedule.
5. Use Candidates → Interview calendar for the agenda, day, week and month views. The agenda includes unscheduled work. After the start record attendance or no-show. Enter reasons for absence or changes. After attendance, enter client feedback, optional scores from 1–5 and the decision. Next round and Additional interview create scheduling work.
6. Update the official candidate stage through the existing candidate status controls. Interview decisions are tracked separately. Cancel an outstanding booking before closing a candidate or requirement to release the panel time.
7. Use Reports → Recruitment analysis for interview summaries and Excel. These include rounds created in this workflow. Conversion divides selected decisions by distinct attending candidates in each group. The interview estimate applies that rate to the selection target, initially five. Small groups can give unreliable estimates.

## Access and reminders

- Coordinator is a name used for tracking and filters. It grants no permissions. Existing candidate and requirement permissions control access.
- Scheduling and rescheduling escalate at 4, 8 and 24 working hours. Next rounds use 8, 16 and 24. Feedback defaults to 12, 24 and 48 or one, two and four times the round deadline. Recruiters and mentors see the first level, managers the second and admins the third.
- Attendance escalates 15 minutes, one hour and three hours after the scheduled end. Unconfirmed bookings escalate after two and four working hours and within 30 minutes of the start.
- Calendar and bell reminders work in the ATS. Automatic candidate reminder emails are off by default. Set INTERVIEW_EMAIL_REMINDERS=true on a continuously running backend only after verifying mail configuration and recipient data. The worker checks once a minute and claims each upcoming 24-hour, 3-hour and 30-minute window once per scheduled start. Failed sends are logged and require manual follow-up. Initial invitation sharing remains manual.
- Before deployment check the unique active and occupied indexes on interviewrounds. Verify the frontend public root can open the invitation without login and the backend allows that origin. No external calendar permissions are required.
