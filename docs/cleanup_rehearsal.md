---
type: runbook
status: demo
description: Local C007 rehearsal, test boundaries, rollback and anonymous field measurements.
---

# Four-report cleanup rehearsal

Run `npm run build` then `npm run demo:cleanup`. Visit [the isolated desk](http://127.0.0.1:3467/cleanup-demo) and enter the temporary code printed in your terminal. Keep the terminal private. Stop with Ctrl+C. Restart for a fresh database, different scope and sign-in code. Never run this against a municipal register.

The launcher creates an in-memory PostgreSQL database using the project migrations and 30 categories, 20 departments and four fictional reports. It does not import the 800 historical grievances. It uses the real intake handler, receipt and tracking rules, classification fixture, policy function and assignment SQL. It starts the Next application with a loopback transport that implements only the cleanup RPC. Use /cleanup-demo here. The rest of the app needs its normal backend. The normal officer console also has an eligible C007 review panel. Its disabled endpoint returns 404 unless an explicit isolated scope is configured. No live reports can be enrolled for operation.

## Operator script

Each action requires a separate confirmation. The four GRV records are already saved so the total starts at four. Review time refers to a compressed January 2026 scenario.

1. Select A, confirm the rear plot and open a job. Select B, confirm the same plot and attach it. Read the two different receipts and one receiver ID.
2. Select C and confirm the front gate across the road. Create a second job.
3. Return to A. Start cleanup, report crew completion, then verify clear. For the alternate run omit only the final verification.
4. Select D and confirm the rear plot. Open a recurrence after clearance or request reinspection if clearance is missing. Reload. Expect 4/3/1/3 or 4/2/0/2 for reports, jobs, recurrences and accepted orders respectively.
5. Select A to record simulated follow-up observations. Disputing prior proof holds the site for reconciliation. Correcting a mistaken link ends the link without erasing its history. Never interpret these simulated visits as field results.

**Test boundaries.** The regular department outbox contains four independent assignments. The separate cleanup receiver lives in the disposable database and deduplicates by job. Neither channel sends municipal messages. This is an officer workflow rehearsal, not a full transcription or model benchmark. The optional `npm run demo:cleanup -- --live-classification` sends only the four synthetic complaints and category context to Gemini using a configured shell API key and may incur charges. It aborts on unresolved, unsafe or mismatched classification. It does not enable speech upload, embeddings or field dispatch.

## Verification and recovery

Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db`, `npm run build` and `python -I map/_tools/links.py .`. With Python Playwright and Chromium available run `python scripts/check_cleanup_browser.py`. Set `CLEANUP_RECORD=1` for the paced walkthrough recording. Browser evidence goes under ignored `test-results/`. Phone width is emulation.

The server gate requires both `SANITATION_JOBS_ENABLED=true` and a UUID `SANITATION_DEMO_SCOPE`. The launcher supplies both. Leave them unset elsewhere. For rollback stop the rehearsal worker, disable the flag, preserve any external staging audit, reconcile accepted IDs and rerun ordinary assignments. No down migration or seed reset is required. Scope, visibility or report revision drift blocks the run rather than returning stale history. Restart the isolated rehearsal to recover. Production requires named, scoped staff accounts, independent verifier identity, an approved receiver and an operational reconciliation process.

## Field evidence

Use a partner-approved minimized register and two reviewers. Compare manual and assisted decisions on the same cases in counterbalanced order. Capture time including corrections. Count all eligible sites due at day seven, including missing visits. Do not put the source register or citizen details in this repository.

Run `npx --no-install tsx scripts/cleanup-evidence.ts PATH_TO_PRIVATE_JSON` with the following anonymous format. The empty example contains no observations. Use AUTHORIZED only with approved data.

```json
{"source":"SYNTHETIC","comparisons":[],"dueVisits":[],"economics":null}
```

| Collection | Required fields |
|---|---|
| comparisons | registerSeconds, assistedSeconds, registerWrong and assistedWrong. Use booleans for errors. |
| dueVisits | arm of REGISTER or ASSISTED, at48h and at7d of CLEAN, DIRTY, UNKNOWN or MISSING. One row per eligible cleanup. |
| economics | fee, fixedCosts, acquisitionSpend, payingOrganizations, jobs, reportCosts. Use consistent rupee amounts. Include allocated retry and support costs in the per-report array exactly once. |

Enable `NIVARAN_USAGE_METRICS=true` for aggregate provider attempt logs. No transcript, token credential or citizen identifier is emitted by the meter. Missing usage is null. Reconcile actual charges and staff time independently. Do not infer willingness to pay from a demo.

Before claiming field validation collect a signed scope, procurement decision, local device recordings with consent, independent adjudication, actual downstream IDs and 30 days of approved measurements plus seven days of follow-up (see the local sanitation demo implementation plan for decision thresholds).

## Acceptance record · 18 December 2026

Production build, typecheck, lint, 36 application tests, 19 database tests and both browser scenarios passed locally. The browser opens a pre-staged officer run. Standalone integration tests exercise the citizen handlers with a local adapter, assignment SQL and token ownership. They do not drive the complete citizen wizard or the ordinary officer console through the browser.

| Finding | Local result | Remaining evidence |
|---|---|---|
| P0-1 · History | Seed files untouched. Rehearsal records isolated and labeled. | Authorized local cases with independently adjudicated outcomes. |
| P0-2 · Baseline | Unsupported SLA statistic removed. | Any replacement statistic needs its own underlying records. |
| P0-3 · Site | Two sites, explicit choice, corrections and ambiguity guard. | Real landmark aliases and held-out officer decisions. |
| P0-4 · Recurrence | Time, proof, late submission and disputed cleanup checked. | Separate verifier identity and field evidence. |
| P0-5 · Impact | Revisit actions and missing-data accounting tested. | Actual day-two and day-seven observations. |
| P1-1 · Differentiation | Four-report comparison scenario and anonymous measurement tool. | Measured manual and assisted comparison. |
| P1-2 · Delivery | Local durable receiver, replay protection and lost acknowledgment test. | Authorized municipal integration and independent confirmation. |
| P1-3 · Speech | Synthetic multilingual text and desktop/mobile-width browser runs. | Physical Android and iPhone voice tests in Marathi, Hindi and mixed speech. |
| P1-4 · Economics | Optional usage events and local cost calculator. | Actual invoices, operator time, acquisition cost and renewals. |
| P1-5 · Procurement | Trial terms and owner checklist in the plan. | Sponsor approval, authorized buyer and written commercial decision. |

## One-ward pilot offer for review

Proposed 30-day shadow trial for up to 500 reports in one ward at ₹15,000, subject to procurement. Retain the official register and exclude all live work-order writes. Start with a de-identified comparison on 20 cases. Agree on the supervising officer, budget owner, data custodian, deletion date, stop contact and decision meeting before intake. Issue a day-30 decision report and a day-37 follow-up. Any operational intervention needs separate written approval.

Record the baseline handling time and accepted link errors alongside the assisted results. Seek at least a 30% reduction in review time with no additional errors. Stop on a lost receipt, leaked information, changed grievance deadline or duplicate order. No environmental improvement can be attributed to a shadow trial alone.
