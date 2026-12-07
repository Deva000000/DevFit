# DevFit Coach pilot

## Pilot workflow

1. Owner checks an existing email in **Admin → Trainers**, then approves it and sets 1–50 slots. For an approved trainer, change **Client slots** and choose **Save client slots**. Reopen Coach to load the updated limit. This keeps existing clients and pending invites; the role is separate from Pro and does not change any billing.
2. The approved trainer opens **Coach** from the bottom navigation. In **Setup → Trainer profile**, save the team name and optional contact details. Malaysian WhatsApp numbers can start with `01` or `+60`. In **Clients → Invite client**, enter the client's exact DevFit sign-in email. Pending invites and cancellations are managed in Clients.
3. The invited client signs into their own account and opens **My Trainer** from the bottom navigation. The invitation is in-app, expires after seven days, and does not send email. The client accepts; nothing is shared until they select categories and tap **Sync with trainer**.
4. **Dashboard** reflects synced workout logs and separates logged sets, no log, a coach-assigned rest day, and unavailable/withheld data. Dates use Malaysia time and can be reviewed up to 90 days back where consent allows. **Clients** shows selected daily data and sends reviews. **Setup** publishes the selected client's weekly schedule, diet guide, calorie and macro targets, steps and sleep.
5. **My Trainer** shows the team's contact details, latest assigned plan and recent reviews. Assigned targets and routines remain separate from the client's personal editor; the client can follow them and log in the usual tabs without replacing saved programs or logs.

## Access and operations

- One active trainer per client. Pending invites reserve a slot until accepted, declined, cancelled, or expired. The owner can reduce the cap; this does not evict existing clients. A revoked role ends all its links and pending invites.
- Changing selected sharing categories starts a new sharing period at the current Malaysia calendar date. The selected categories reflect canonical cloud logs whenever the trainer refreshes. Unsynced local edits are not visible to the trainer. Reconnecting requires a new invite and fresh consent.
- The browser does not store coaching API payloads in local storage or the PWA cache. A disconnected trainer cannot request any more data; content already seen or copied cannot be recalled.
- The API derives identity from the signed, revocable session. The database resolves membership, current approval and consent inside its service-only RPCs. RLS is enabled on all three private tables; no direct browser grants exist. Existing app documents are only read, and only selected date fields are returned. Trainer profile, assigned plan and reviews have no write path into personal data or billing.
- Do not include raw coaching notes in production debugging or analytics. The existing encrypted owner backup does not include the new private Coach tables. Before a broad paid rollout, establish a private backup/restore procedure and confirm retention expectations for coaching records.

## Release

This adds an **additive** database migration; verify it and its grants before deploying the frontend. Run the DevFit reliability workflow, including the rollback-only Coach regression and simulated browser sessions with distinct test identities. For the initial production pilot, leave all trainer roles unset at release and have the owner approve only their own test account first. Use a separate consenting test account for the client-side steps. Before expanding the pilot, verify live cloud sync, trainer removal and a real phone Home Screen session, and confirm backup coverage for coaching records.
