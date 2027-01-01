# DevFit Coach pilot

## Pilot workflow

1. Owner checks an existing email in **Admin → Trainers**, then approves it and sets 1–50 slots. For an approved trainer, change **Client slots** and choose **Save client slots**. This keeps existing clients and pending invites; the role is separate from Pro and does not change any billing.
2. The trainer opens **Coaching** from the bottom navigation. In **Clients**, add the team name, then **Invite** with the client's exact DevFit sign-in email. Pending invitations are listed there and can be cancelled.
3. The client sees the invitation in their own **Coaching** tab (with a dot, a line on Home and an item under the bell). It expires after seven days and sends no email. **Join and share my progress** connects and shares workouts, daily food totals and check-ins from that day. **Join without sharing** only connects; sharing can be switched on later, per category.
4. **Overview** lists every client for the last seven days and groups them: needs attention (with the reason), getting started, on track. Open a client for the day-by-day grid, one day's log, and **Send feedback**.
5. **Plans** builds what the client follows. **Load from library** takes a program from the trainer's own saved Training programs, or a diet from their saved Nutrition plans, and spreads workouts across the week; days can be changed. **Edit** opens the normal Training or Nutrition editor on a draft. **Save to my library** keeps a client's plan as a template. Nothing reaches the client until **Send plan**.
6. The client's **Coaching** tab shows coach feedback, today's workout and targets, the last seven days, the full plan and what the coach can see. Assigned workouts and meals also appear in Training and Nutrition, ready to log. Personal programs and logs are never replaced.

## How a week is counted

`coach-week.js` is the only definition and both sides use it. Workouts: days with a logged set, against planned days. Diet: calories within 10% of the target and at least 90% of the protein target. Steps and sleep: the coach's target is reached. Today stays open until it is done. Attention reasons need a plan, shared categories and days after both the plan and sharing began, so a new client is never shown as behind.

## Access and operations

- One active trainer per client. Pending invites reserve a slot until accepted, declined, cancelled, or expired. The owner can reduce the cap; this does not evict existing clients. A revoked role ends all its links and pending invites.
- Changing selected sharing categories starts a new sharing period at the current Malaysia calendar date. The selected categories reflect canonical cloud logs whenever the trainer refreshes. Unsynced local edits are not visible to the trainer. Reconnecting requires a new invite and fresh consent.
- The browser does not store coaching API payloads in local storage or the PWA cache. A disconnected trainer cannot request any more data; content already seen or copied cannot be recalled.
- The API derives identity from the signed, revocable session. The database resolves membership, current approval and consent inside its service-only RPCs. RLS is enabled on all three private tables; no direct browser grants exist. Existing app documents are only read, and only selected date fields are returned. Trainer profile, assigned plan and reviews have no write path into personal data or billing.
- Do not include raw coaching notes in production debugging or analytics. The existing encrypted owner backup does not include the new private Coach tables. Before a broad paid rollout, establish a private backup/restore procedure and confirm retention expectations for coaching records.

## Release

`20270101090000_devfit_coach_overview.sql` adds one read-only function for the weekly overview. Apply it in the Supabase SQL editor before or after the app release: without it the Overview shows today's workout status only, and everything else works.

Coaching uses **additive** database migrations; verify it and its grants before deploying the frontend. Run the DevFit reliability workflow, including the rollback-only Coach regression and simulated browser sessions with distinct test identities. For the initial production pilot, leave all trainer roles unset at release and have the owner approve only their own test account first. Use a separate consenting test account for the client-side steps. Before expanding the pilot, verify live cloud sync, trainer removal and a real phone Home Screen session, and confirm backup coverage for coaching records.
