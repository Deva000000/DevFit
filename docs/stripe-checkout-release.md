# Stripe checkout release checklist

## App-only checkout

- New Stripe and DuitNow orders are restricted server-side to one calendar month
  of DevFit Pro. Settings has no coaching selector, poster, new student-card
  intake, or duplicate name/phone form. Existing orders, invoices, receipts,
  eligibility records and Admin review are retained; no schema change.
- Stripe uses automatic billing-address collection (only where required).
  Card payments don't require Apple Pay. FPX was unavailable in the live
  DevFit payment-method configuration when checked; Stripe requires a valid
  Malaysian Business Registration Number for FPX. If approved, enable FPX
  under Stripe Payment methods and verify it in a fresh Checkout Session.
  Until then, DuitNow QR is a manual-review bank payment fallback.

## Live release verified — 2 December 2026

- Code 6c24d6c deployed READY as dpl_BBtAPQe4n7knMUMU661qcsPY7bcw on
  https://devfitportal.vercel.app. Stripe enabled in live mode, QR secondary.
- Actual Production build passed the live account/key/read/schema/catalog gate.
  GitHub runs 46887585359 and 46887575363 passed reliability and SQL regressions.
- Production signature probe: valid signed non-mutating event HTTP200;
  tampering, missing signature and wrong mode HTTP400. This is NOT a real
  Stripe charge/delivery test. Real payment acceptance evidence is sandbox below.
- Unsigned createCheckout, invoice and Admin orders requests HTTP401. All 39
  PWA shell asset hashes matched. Backend code, scripts, migrations, test files,
  package.json and .env returned HTTP404. No new error/fatal runtime logs found
  for this deployment during the post-release scan.
- Final subscriber fingerprint still d89cc3c6a201ed909337233c941c3050:
  27 accounts, 14 Pro, unchanged start/expiry/history membership fields. Zero
  production checkout/student test records and no real charges created.
- Safe report-only rollback is bd06363 / dpl_C1MbongNuTRci1Z933sdiuyvMWAZ.
  Do NOT roll back to 24001de, which had unsafe repository-root static output.
- Remaining owner checks: old exposed key revocation, invoice business address,
  commercial hosting suitability, real-phone payment/invoice usability and
  Resend sender configuration. Student requests are visible in Admin; queued
  notification is not proof of email/WhatsApp delivery. No 2,000-user capacity
  or zero-future-bug claim is made.

## Production preparation history — 2 December 2026

- Owner authorized the live release. Replacement key saved privately in
  Production; Stripe reports charges and payouts enabled and no overdue tasks.
- Production Stripe and student migrations applied. All 27 subscriber records,
  including 14 Pro accounts, retain fingerprint d89cc3c6a201ed909337233c941c3050.
  Billing tables have RLS and no browser grants; all four privileged functions
  deny anon/authenticated execution. Student cards are private, JPEG-only, 450KB.
- Live webhook we_1UiD4eBfCrpgeOl49IuuPMcR configured at the canonical
  /api/stripe-webhook URL. Secret saved privately, not copied to Preview.
- Read-only production build gate now checks the actual DevFit Stripe account,
  live Session read permission, billing tables and nonzero package catalog.
  Failed credentials/schema checks prevent a release; no test charge is made.
- 183 local automated tests and release-asset integrity check pass. Hosted
  sandbox acceptance below remains the payment-flow evidence. Live deployment
  and post-release checks are pending at this commit.
- First production build passed the live credential/schema gate. A public-path
  smoke check caught the unsafe root static output including backend sources;
  immediately restored report-only bd06363. Replaced root output with an
  allowlisted 74-file public build and added a regression rejecting unexpected
  output files. No .env was served and no customer records were changed.
- Student owner email delivery is not verified/configured. Admin review works;
  queued notification is not a delivered email. Business invoice address and
  commercial hosting-plan suitability still require owner confirmation.

## Historical pre-release checkpoint — 2 December 2026

- NOT live. Production is still `bd06363`; the billing/student tables are absent
  from production, and production mode/signing-secret/enablement are not configured.
- Payment code `fc2ed4b` fixed Vercel's lazy JSON getter consuming Stripe's raw
  body. Hosted signed requests changed from HTTP400 to HTTP200. 179 tests and
  GitHub CI run `44000583780` passed on 17 November.
- Actual sandbox Checkout succeeded for app, coaching and approved-student
  packages. Verified decline, 3DS, cancellation, invoice isolation, owner recovery,
  partial refund, private student-card approval/removal and concurrent replay.
  A MYR160 student payment fulfilled through Stripe's webhook with browser return
  stopped; event `evt_1UcbqLPhSpI9fP66IwgsSUye` had zero pending deliveries.
- Those are SANDBOX results, not proof of live charges or 2,000-user capacity.
- Stripe connection now requires reauthentication. Sandbox endpoint cleanup
  cannot be checked until reconnected. Temporary Vercel automation credential
  cleanup is also not verified; see `staging-window-status.md` for its exact note.
- Staging is paused. Student-evaluation was restored on 2 December and verified
  ACTIVE_HEALTHY with matching baseline counts/schema. Production remains healthy.
- Preview enablement was saved false on 2 December (new builds pick this up).
  No production credentials were decrypted, billing migration applied or customer
  entitlement changed during this status check.

## Historical checkpoint — 16 November 2026 (superseded above)

- Production report-only hotfix: `bd06363`, v4.97.1. No billing rollout or
  customer database writes. Previous programs are visible without metric cells,
  historical period selection is directly available, renewal does not limit dates.
- This branch simplifies the training contact/poster into nested collapsed details.
- Student-card submission and owner review are implemented and tested locally.
  The private request and support notification outbox job commit together.
  Approval unlocks the student offer, never Pro or payment. Cards are removed
  after review; failed removal is visible/retryable. Hosted acceptance remains.
- User approved a temporary pause of Student-evaluation solely for an RM0 staging
  test window. Student-evaluation is restored and verified ACTIVE_HEALTHY on
  16 November, with matching baseline counts and schema fingerprint.
  Pause staging before restoring Student-evaluation, verify restoration, and never
  pause production DevFit. Supabase restore may update service/database versions;
  review compatibility and recovery readiness before starting the window.
- DevFit-staging `dtoyftljdfdsgmdvjoxv` was created at RM0 and 25 migrations
  installed. It is paused to leave Student-evaluation running. The new student
  migration still needs hosted application. Stripe sandbox connection exists.
- Preview now has its explicit staging URL and separate random JWT/admin secrets.
  The staging service key and hosted webhook acceptance remain pending.
  Sandbox webhook `we_1UcIzIPhSpI9fP669WWWQqUY` was created; its signing secret
  and explicit staging checkout origin are saved privately in branch Preview.
  The endpoint is DISABLED until testing is ready. The branch URL currently
  redirects unsigned requests to Vercel Authentication (HTTP 302), so direct
  Stripe delivery is not accepted yet. Do not disable project-wide protection
  or mistake an authenticated browser test for real webhook delivery.
  Never use production database credentials in Preview.
- Preview `e59e5df` is READY; GitHub run `43814407041` passed. It includes the
  current main/report hotfix, student approval, Stripe primary and QR secondary.
  Production remains `bd06363`; no customer billing migration or rollout occurred.
- Local QA: 178 automated tests, 9 rollback-only SQL suites on a fresh PostgreSQL
  schema, and synthetic browser student/payment flows at 390/1280px passed.
  These results do NOT establish real hosted payment completion or 2,000-user capacity.

This integration is disabled by default. Do not enable it with a key pasted into
chat, and do not switch live payments on before the hosted sandbox checks pass.
No customer payments or production migrations are part of the local QA.

## Product rules

- App: one non-recurring payment buys one calendar month. Existing active access
  is extended; the original day-of-month is retained across shorter months.
- Coaching: one payment buys the selected 4, 8 or 12 weeks of Pro. Coaching
  onboarding/service start is arranged separately with DevFit.
- Student coaching is only offered after card review in Admin. An authenticated
  account submits consent, contact details and a compressed card; the server
  atomically queues the owner notification. Owner approval changes eligibility
  only. Direct approval-flag edits through the old Admin action are rejected.
- Amounts come from server configuration/price snapshots, never browser inputs.
- Only verified Stripe-paid sessions and payment intents may fulfill an order.
  Success URLs, payment email edits, uploaded receipts and client Pro flags cannot.
- Test orders never change any account entitlement. Duplicate delivery does not
  extend Pro twice. A Stripe payment intent cannot fund multiple orders.
- Admin Payments can refresh history, check a pending order directly with Stripe,
  open its account and download the same verified invoice. Reconciliation requires
  an authenticated owner session and configured matching test/live credentials;
  it never trusts a manually entered amount or offers a manual paid toggle.
- Refund/dispute notifications suspend Pro (not login or history) until owner
  review of all remaining manual/paid periods. Resolving the review does not
  restore Pro automatically: the owner sets the correct remaining access dates.
- Invoices are generated from paid records, scoped to the signed-in owner or
  authenticated admin. These are payment documents, not validated government
  e-Invoices. Confirm merchant identity/address and tax requirements before launch.

## Private environment configuration

Configure these server-only values in Vercel. Never commit values or paste them
into a chat, frontend script, URL, command argument, screenshot or public file.
Staging also requires its own `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`,
`DEVFIT_JWT_SECRET` and `DEVFIT_ADMIN_PASSWORD`. Set the staging database URL
explicitly: the application's default is the customer production database.
Do not copy production credentials to Preview. Owner backups must include
`devfit_checkout_orders` and `devfit_checkout_eligibility` as well as subscriber
records; account deletion currently removes associated payment records by cascade.

| Name | Sandbox | Production |
| --- | --- | --- |
| STRIPE_SECRET_KEY | replacement restricted test key | replacement restricted live key |
| STRIPE_MODE | test | live |
| STRIPE_WEBHOOK_SECRET | sandbox endpoint signing secret | live endpoint signing secret |
| DEVFIT_STRIPE_ENABLED | true after endpoint configured | keep false until sandbox acceptance |
| DEVFIT_INVOICE_BUSINESS_NAME | real merchant identity | real merchant identity |
| DEVFIT_INVOICE_BUSINESS_ADDRESS | real business/contact address | real business/contact address |
| DEVFIT_CHECKOUT_ORIGIN | exact HTTPS staging origin, no trailing slash | https://devfitportal.vercel.app |

Use distinct sandbox and live keys/endpoints. Hosted Checkout redirects do not
need a publishable key in this implementation. Restricted keys must permit the
Checkout Session creation/retrieval, PaymentIntent retrieval and Charge retrieval operations used here;
grant only the documented permissions needed, not blanket account access.

Webhook URL: `https://devfitportal.vercel.app/api/stripe-webhook` (use the staging
origin for sandbox testing; never send test traffic to the customer database). A dedicated
rewrite to a signature-authenticated private handler in the existing admin
function preserves 12 public Vercel functions. Verify raw-body handling on the
actual deployed runtime; reserialized JSON must fail signature verification.

Listen for:

- checkout.session.completed
- checkout.session.async_payment_succeeded
- charge.refunded
- charge.dispute.created

## Required before deploying to customers

1. Rotate/revoke all exposed keys. Confirm Stripe account is ready for live
   payments and the hosting plan permits the intended commercial use.
2. Apply/review the additive billing migration on staging first. RLS must deny
   anon/authenticated table access; only service_role can fulfill payments.
3. Sandbox hosted Checkout: successful card, cancellation, decline, authentication
   challenge, delayed payment, webhook before/after redirect, close app after pay,
   lost create response, duplicate delivery and simultaneous confirmation.
4. Verify the signed-in DevFit account (not an edited Checkout email) receives the
   payment and invoice. Another account must not access an order or invoice.
5. Real refund/dispute deliveries, including replay and partial refunds, must
   trigger the owner-review flow without deleting data or banning login.
6. Test invoice download in Android Chrome and a real iPhone Home Screen app.
7. Verify coaching/student eligibility and preserve existing active Pro periods.
8. After those checks, deploy the migration, application and private live
   configuration as a coordinated release. Do not publish a half-working Pay UI.

Payment-method requirement updated: Stripe is the primary/default choice and
DuitNow QR is a secondary, explicitly selected manual-verification choice.
Receipt submissions remain available even when Stripe is enabled. QR and Stripe
have separate histories; no receipt is promoted into a trusted Stripe payment or
used for automatic activation. Student QR submissions also require owner-approved
eligibility. Existing paid account access must not be changed by this UI rollout.

The browser UI QA uses mocked payment responses. Unit tests use synthetic keys
and provider responses. PostgreSQL tests use disposable local data. None is a
substitute for the hosted Stripe sandbox acceptance checks above.
