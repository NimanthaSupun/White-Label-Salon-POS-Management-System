# Pilot handover · 29 December 2026

**Local rehearsal only.** The automated checks use synthetic records and temporary databases. The salon database was not migrated. Keep live use on hold until the checks below have evidence and named approval.

## Start here

1. Use the [setup instructions](README.md) on a clean machine with the reviewed source, lockfile and development credentials. Run `pnpm check:pilot` from the repository root. Keep the test log with the revision and runtime versions. Check that the recovery drill rejects a corrupted archive.
2. On isolated staging, test the installation's actual domain, branding, owner sign-in, database, file storage, private networking and session expiry. Check that a different salon cannot use this salon's session.
3. Agree the supported operations with the owner. Confirm approved tax applicability, rates, invoice layout, receipt numbering, discount limits and refund window. Keep supplier returns and back-bar activity out of a live deployment until their valuation policy and production controls are verified. Confirm whether future bookings may be started early.
4. Run a full trading day with test records. Have each operator use their own login, including sign-out on shared terminals. Use the [exit checklist](README.md#exit-checklist) and record the actual result of every step. Include keyboard, touch, low connectivity and print tests on each device in scope.
5. Before any cutover, assign an incident contact, approve acceptable data loss and recovery time, schedule encrypted offsite backups, and rehearse recovery on staging with a separate key custodian. Confirm the last receipt, payment methods, pending refunds, cash balance, inventory, commissions and attachments. The disposable drill cannot prove those business totals or offsite retention.
6. Keep a record of the approved revision, backup identifier, release owner, migration results and rollback decision. Never restore over a running salon. Allow staff access only after the owner reconciles the restored data and the technical lead approves the switch.

## Staff practice

| Operator | Demonstration | Expected result |
| --- | --- | --- |
| Reception | Book and complete a test visit, collect mixed payment, re-open the receipt | One receipt, correct change, no duplicate charge |
| Manager | Attempt owner financial report access and follow the agreed escalation procedure | No financial download |
| Stylist | Check assigned visits and earnings | Own information only |
| Owner | Review discounts, reverse a test receipt, compare payments, stock and commission | Matching correction references and no unexplained differences |
| Owner | Download filtered PDF and XLSX from Sales report | Same dates, cutoff, selected amounts and totals. Store privately and delete test copies |

## Incident response

- **Payment outcome unclear.** Stop collection on that cart. Record time and receipt or draft identifier. Compare the posted sale, drawer and terminal confirmation. Never capture the same tender twice. Escalate disagreements to the owner before correcting the ledger.
- **Connection lost.** Suspend online posting. Follow the salon's approved outage procedure. Recheck the latest state after reconnecting. Do not assume a queued offline sale exists.
- **Printer failure.** Verify the posted receipt and use reprint. Do not create a new sale to obtain paper.
- **Stock or payment difference.** Retain the original records and stop affected postings. Compare the lot, transfer, return, tender and correction history before an authorized adjustment. Record the reason and operator.
- **Suspected exposure.** Restrict affected access, preserve audit evidence, revoke affected sessions and alert the incident owner. Keep customer data and credentials out of ordinary support messages.

## Approval record

Copy this table into the release record for each salon. An empty evidence field means pending.

| Decision | Approver | Date and environment | Evidence or unresolved issue |
| --- | --- | --- | --- |
| Tax, invoices and reporting basis | Owner and accountant | | |
| Staff workflow, receipt and hardware | Owner and operators | | |
| Performance, outage and support coverage | Technical lead | | |
| Backup retention, access and timed restore | Recovery owner | | |
| Release scope and deployment | Owner and release lead | | |
