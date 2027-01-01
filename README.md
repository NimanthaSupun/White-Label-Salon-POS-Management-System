# White-label salon POS

The workspace contains a Next.js staff application in `apps/web` and a NestJS API with Prisma and PostgreSQL in `apps/api`. Each salon has its own deployment and database. Business dates use Asia/Colombo. Monetary amounts are in LKR.

## Run a local rehearsal

Follow the [setup and owner bootstrap instructions](infrastructure/pilot/README.md#development-on-kali) for environment files, PostgreSQL, Redis and the two development servers. Check the target database before deploying any migration. Keep real customer data, credentials and payment details out of rehearsals.

With the [pilot prerequisites](infrastructure/pilot/README.md) installed, run these from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/api exec prisma generate
pnpm test
```

For a full local rehearsal, run `pnpm check:pilot`. It includes the production dependency audit, builds, lint, tests, database upgrade, backup restoration and four-role Chromium checks. It requires Docker, PostgreSQL client tools, Python requests and Selenium, Chromium and a compatible driver. The integration and browser checks create disposable databases.

## Owner walkthrough

1. Sign in, verify the salon settings and configure services, staff and retail products.
2. Receive test stock and verify batches. Keep tax disabled until the actual policy is approved.
3. Book and complete a visit, open checkout, record a split payment and check the receipt.
4. Check the owner overview, Finance reconciliation and Sales report. Compare each payment method with the receipt. Record a test correction and review its history.
5. Download PDF and Excel from Sales report. Both use the applied dates, method and cutoff across matching pages. The 2,000-entry limit is enforced before generation. Narrow the range for larger reports.
6. Repeat access checks using manager, receptionist and stylist accounts. Only owners can export financial reports. Handle downloaded files as private business records.

## Release scope

This is a local pilot candidate. External approvals, on-device testing and deployment are still outstanding. See the [release checklist](infrastructure/pilot/README.md#exit-checklist). The stock valuation, back-bar and supplier return workflows retain development/test restrictions. Sales reconciliation does not establish accounting profit. The PDF uses a built-in Latin font. Check other scripts in the spreadsheet.

Remaining expansion work includes larger export jobs, dedicated audit and profitability reports, payroll, customer packages and loyalty, notifications, vendor licensing, offline synchronization and physical device integrations. Do not enable real billing on the strength of automated tests alone.
