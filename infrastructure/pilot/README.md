# Salon POS pilot operations

**Release status** — Local rehearsal only. No production sign-off. Use synthetic data until the exit checklist has named approvers and evidence.

See the [pilot handover](HANDOVER.md) for staff practice, incident response and the approval record.

## Development on Kali

Use Node 24.21.0, pnpm 10.34.9, Docker with Compose, Python 3, Bash, OpenSSL, GnuPG and PostgreSQL client tools 17 or 18. Use separate development credentials. Create missing local files from the root .env.example, apps/api/.env.example and apps/web/.env.example. The web copy is apps/web/.env.local. Preserve existing local files. Set matching database settings with a URL-encoded password in DATABASE_URL. Keep secrets outside version control. Confirm the target is the intended development database before migration.

Run from the repository root. Start the final two commands in separate terminals.

```sh
pnpm install --frozen-lockfile
docker compose up -d postgres redis
pnpm --dir apps/api exec prisma generate
pnpm --dir apps/api exec prisma migrate status
pnpm --dir apps/api exec prisma migrate deploy
pnpm --dir apps/api exec prisma migrate status
pnpm --dir apps/api run build
pnpm --dir apps/api run start:dev
pnpm --dir apps/web run dev
```

Status may exit nonzero for pending migrations. Investigate failed or divergent migrations before proceeding. Bootstrap the first owner once using the built API and a protected password file on stdin. Use the owner's email in place of the example. No public registration is needed.

```sh
pnpm --dir apps/api run owner:bootstrap owner@example.test < /run/secrets/initial-owner-password
```

## Release rehearsal

After the frozen install, run `pnpm check:pilot` from the repository root on a local rehearsal machine with the browser prerequisites below. This builds the API and web app, checks dependencies, runs lint, tests, disposable PostgreSQL migrations, two independent demo instances, recovery and the browser walkthrough. For the smaller unit, HTTP and service worker suite use `pnpm test` after generating Prisma. Never use production secrets on this runner. Run instances.py only from verify.sh.

Pin the reviewed commit, lockfile, runtime and image digests in the release record. Build once in a clean checkout with no salon credentials. Record checksums of the built release, retain its migrations and keep the matching previous release available. Do not transfer developer dotenv files or seed fixtures. Check out the exact reviewed revision on the target if rebuilding is necessary. Rehearse the same build and migration sequence on an isolated copy. Freeze writes before cutover, verify a fresh backup and reconcile last receipt, drawer, stock and audit totals. Prefer a reviewed forward fix. Roll back binaries only after proving schema compatibility. Otherwise restore to a new instance with the matching release and account for all changes since backup before switching traffic.

## Instance boundaries and threats

- Assign each salon its own host or isolated service account, DNS name, private database, credentials, Redis namespace, backup volume and key. Keep the API and Next server on loopback. Publish only HTTPS through the reverse proxy. The Caddyfile is a template requiring SALON_HOST and optional WEB_PORT. Verify certificates, host forwarding and HTTP redirect in staging. Never expose development database or Redis ports. Keep the API URL server-side.
- Set NODE_ENV=production and APP_ORIGIN to the exact external HTTPS origin. Set API_BASE_URL to the private API ending in /api/v1. Run the built API from apps/api and use pnpm --dir apps/web exec next start --hostname 127.0.0.1 --port 3000 for the web process. Use a supervisor. Use separate runtime, migration and backup principals. Restrict the runtime role to application operations, deny schema ownership and audit table modifications beyond required inserts and reads. Test trigger and row-lock permissions after provisioning.
- Browser requests carry a host-only session cookie. HTTPS selects the secure prefix. The Next server forwards session and origin information to Nest. Role and ownership enforcement belong in the API. Verify rejected origins and CSRF failures, inactive accounts, logout and expiry. Sessions last eight hours. After a suspected compromise disable affected accounts, revoke sessions, rotate affected secrets, preserve evidence and involve the designated incident owner. Record time, release, affected records, corrective actions and required notifications.
- Run **one API process** for this pilot. Login limits are in memory and reset on restart. The configured thresholds are 120 attempts per minute per installation, 30 per minute per source and 10 per ten minutes per normalized account. The server-side proxy can share a source address across staff. Monitor 429s. Do not horizontally scale before shared throttling and a tested outage policy. The optional Redis connection caches public branding for 60 seconds under the configured origin. Database outage must block authentication and posting.
- Check /api/v1/health, /api/v1/health/database and /api/v1/health/redis privately. Alert on repeated failures, login throttling, backup failures, disk pressure and unexpected permission denials. Suppress cookies, URL queries, bodies, health internals, SQL parameters, uploads, tokens and connection strings from logs. Use request identifiers and restrict log access. Database audit triggers restrict edits. Administrators still have privileged access.
- Keep the service worker limited to the public connection notice. Increment its version when changing that page. Test updates after closing older tabs. Sign out online before clearing site data. When offline lock the device, reconnect and verify sign-out. Check any interrupted payment against its sale and receipt before retrying. Browser connectivity indicators cannot confirm API availability.
- Do not collect health notes or export customer data without an approved purpose, authorization and retention policy. Verify owner-only receipts, validated uploads, escaped user content and private access logs. Obtain local privacy, tax, receipt and licensing approval before live use. Never infer tax applicability from a development default.

## Encrypted backup and recovery

The database contains branding images and receipt attachments. The backup excludes sessions. Escrow configuration, role grants, release files, custom bundled assets and recovery keys separately. Keep the private decryption key off the application host. Verify the full recipient fingerprint independently before importing its public key into the dedicated backup account.

1. Provision the approved offsite storage as a dedicated mount at /mnt/salon-backup with restrictive permissions, atomic rename, retention protection and access monitoring. Configure retention at the storage provider. Test expiration and recovery before relying on it. This code never deletes older published archives.
2. Review the service templates. Use a dedicated salon-backup account and protected /etc/salon/backup.env with PGHOST, PGPORT, PGUSER, PGDATABASE, PGPASSFILE, GNUPGHOME and BACKUP_RECIPIENT. Use a read-only database account with full dump visibility. Do not set BACKUP_LOCAL_DRILL outside isolated tests. Set the install path to the reviewed release. Install the units only on the approved host. The proposed daily schedule is 02:00 Colombo time. Monitor timer execution, archive age, checksum and size independently.
3. On a trusted isolated recovery machine, obtain the approved archive through an authenticated channel. Check its provenance separately. A checksum detects damage but cannot authenticate the sender. Run infrastructure/pilot/restore-drill.sh with the archive directory. It verifies the checksum, decrypts through a pipe and restores into a disposable PostgreSQL 17 container without external networking. Compare reported counts to independent records. The container is removed afterward.
4. For actual recovery use a new private database on an isolated host. Verify archive provenance, checksum and decryption before cutover. Use pg_restore with exit-on-error, no-owner and no-privileges, restore role grants, validate migrations, reapply instance configuration and require fresh logins. Inspect attachments and audit records. Reconcile financial totals and missing transactions before reopening. Record measured data loss and elapsed recovery time. Agree RPO and RTO with the owner and schedule recurring drills. Synthetic restore timing alone cannot establish either target.

## Exit checklist

Record date, device, operator, expected result, observed result and approval for each item.

- Owner, receptionist and stylist complete booking, arrival, service, mixed checkout, authorized discount, split tender with change, receipt, permitted reversal, stock and commission reconciliation and daily reporting.
- Test Windows and macOS browsers, Android and iOS, portrait and landscape, keyboard, touch, reduced motion, slow connections, refresh, installed mode, offline recovery, signed-out history and cache clearing. Verify the agreed 58 mm or 80 mm printer and reprints on actual hardware.
- Agree throughput, POS and booking latency, reporting range, availability and concurrency targets. Load test bounded synthetic workloads on staging. Verify competing bookings, last-unit sales and drawer closure. Review alerts and restore evidence.
- Assign support contact, outage process and escalation owner. Train each role on approvals, corrections, payment uncertainty and device locking. Record accepted limitations and remediation dates. Block live use for unresolved critical defects or missing approvals.

## Four-role browser check

After building the API and web app, run `infrastructure/pilot/browser-check.sh` from the repository root as a regular user. It requires curl, Chromium, a matching chromedriver, Python requests and Selenium in addition to the rehearsal prerequisites. The script creates and removes a separate PostgreSQL 17 container, starts both built servers on temporary loopback ports and generates a one-run password. Do not run the Python entry point against an existing installation. This optional test is separate from the CI workflow.

The check uses a 360-pixel mobile viewport. It signs in with each staff role, checks six protected endpoints per role, verifies sign-out revokes the session and checks the Finance redirect for non-owners. The receptionist submits two competing bookings through the API for the same future slot. The browser advances the accepted visit to checkout. The owner posts a three-method payment and records a same-day void. The check verifies receipt change, dashboard figures, individual tender totals and the correction receipt.

The browser check also posts a synthetic goods receipt through the API. It uses the owner supplier screen to approve LKR 2,800, return LKR 700 of stock against a credit note, apply a bank payment of 1,800 and settle the remaining 300 by supplier credit note. It checks payment correction, whole-payment reversal and multi-invoice allocation.

The owner check also transfers one LKR 700 bottle to 250 ml in the back bar, verifies the conversion is locked, returns the stock to retail and checks both quantities and carrying values. Transfers follow the existing development and test valuation restriction.

The owner also verifies service recipe consumption, a back-bar count, filtered sales reporting and PDF/XLSX attachments. Install pdftotext for the optional PDF text assertions.
