# Temporary staging window — 5 November 2026

Authorized: RM0 only. Never pause production DevFit `zngberygrzpkhiqrrzwj`.

Live rollout update, 2 December: code 6c24d6c is live and verified. Billing
and student schema applied with matching subscriber fingerprint before/after;
live webhook created and secret saved privately. Build gate and signed probe
passed; see stripe-checkout-release.md for evidence. Staging remains paused and
Student-evaluation remains ACTIVE_HEALTHY. Sandbox cleanup caveats below remain.

Status checked 2 December 2026 after an interrupted session:
- Staging `dtoyftljdfdsgmdvjoxv` is INACTIVE. Student verification migration
  was applied on 17 November; no customer records or production secrets copied.
- Student-evaluation `cdhiyvqszsqwhteapxpg` was still INACTIVE after interruption.
  Restored on 2 December and verified ACTIVE_HEALTHY. Recovery counts and schema
  fingerprint match the baseline below. Staging remains INACTIVE.
- Production DevFit `zngberygrzpkhiqrrzwj` is ACTIVE_HEALTHY and was not paused.
- Stripe is not released: latest production deployment remains `bd06363`.
- Branch-specific staging URL and separate JWT/admin secrets are configured.
  Staging service key was configured on 17 November. Preview payment enablement
  has been saved false on 2 December; existing deployments still need a rebuild
  to pick up that saved flag. Production configuration was not changed.
- Hosted sandbox acceptance passed 17 November: real declined/successful/3DS
  cards, cancellation, private student card review/deletion, invoice isolation,
  partial refund review, owner reconciliation, duplicate/raw-body signature tests.
  Webhook-only student payment `d9f7974e-0376-4765-bf56-7cd594f68855` paid MYR160
  with browser return stopped; event `evt_1UcbqLPhSpI9fP66IwgsSUye` had 0 pending
  webhook deliveries. Synthetic accounts remained Free as required for test mode.
- Fix `fc2ed4b`: read untouched request stream before Vercel lazy body getter.
  Hosted known-signed probe changed from HTTP400 to HTTP200. 179 unit tests and
  GitHub CI run 44000583780 passed. This is not a production payment rollout.
- Original sandbox endpoint `we_1UcIzIPhSpI9fP669WWWQqUY` was disabled on
  17 November. Replacement `we_1UcbljPhSpI9fP66J8dmdPWz` was used for acceptance.
  Its current status/cleanup cannot be verified: Stripe requires reauthentication.
- Temporary automation credential note: "TEMP DevFit sandbox acceptance runtime
  2026-11-17 — revoke after tests". The current project-details response omits
  protectionBypass, so absence there DOES NOT establish revocation. Audit/remove
  this exact temporary credential in Vercel Deployment Protection before handoff.
- Production still lacks the coordinated Stripe migration/configuration/release.
  Production mode, signing-secret and enablement variables were not present in
  the 2 December metadata check. A Production key exists but was not decrypted;
  its validity/live mode and rotation must be confirmed privately.

Do not delete any project or copy production credentials into Preview. Pause
staging before restoring Student-evaluation to keep within the free-project quota.

Read-only Student baseline before pause:
- Public tables: ci_workspaces 2 rows; ci_staff 0; ci_shares 0.
- auth.users 2; storage.objects 0; public policies 9.
- Column/schema fingerprint: `786a75de23402f179a25a551ed216ca2`.
- No custom login roles, replication slots or pg_cron extension.
- Original database: PostgreSQL 17.6.1.127.

These are counts/metadata only, not copied account data. No customer data or
production credentials may be copied to staging.
