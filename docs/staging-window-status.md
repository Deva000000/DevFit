# Temporary staging window — 5 November 2026

Authorized: RM0 only. Never pause production DevFit `zngberygrzpkhiqrrzwj`.

Status checked 16 November 2026 after an interrupted session:
- Staging `dtoyftljdfdsgmdvjoxv` is INACTIVE; all 25 migrations were installed
  during the test window, without copying customer records or production secrets.
- Student-evaluation `cdhiyvqszsqwhteapxpg` was still INACTIVE. Restored on
  16 November and verified ACTIVE_HEALTHY. Recovery baseline checked separately.
- Production DevFit `zngberygrzpkhiqrrzwj` is ACTIVE_HEALTHY and was not paused.
- Stripe is not released: latest production deployment remains `bd06363`.
- Branch-specific staging URL and separate JWT/admin secrets are configured.
  Sandbox webhook signing secret and checkout origin are configured privately;
  endpoint `we_1UcIzIPhSpI9fP669WWWQqUY` is disabled until staging is ready.
  Staging service key and signed hosted webhook tests remain incomplete. Preview
  Vercel Authentication currently redirects direct webhook traffic (HTTP 302).
  Student-card submission/review is implemented and passed local API/SQL/browser
  tests; its migration has not yet been applied to hosted staging.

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
