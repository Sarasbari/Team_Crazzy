# Paper City | Agentic intake audit

[Public Marathi judge trace](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/8a53d68e04b0747358e62bac561eb814) · GRV-00806. Eight pipeline observations plus a later sharing event. The analysis span lasted 2.47 seconds. The longer trace timeline includes the later publication event. Use this run for Marathi classification, full-history retrieval, duplicate review and successful narration.

[English mock dispatch example](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/45782951aca5215c3ca825aa47891faf). Verified in signed-out Chrome. Only these two runs were shared. Earlier private runs may contain host metadata. Keep them private.

This document supersedes the intake and trace sections of PAPER_CITY_ROLLOUT.md. The rehearsal uses the supplied synthetic history, simulated district roles and mock departmental delivery. It never writes to the hosted district database.

## Earlier English rehearsal checkpoints

1. **Intake**. Both citizen paths invoke the analyzer after confirmation. Selected categories remain evidence. Disagreement requires human review and a sensitive classification on either side preserves protection. The local fallback test returned the same reference twice for one request key. The database tests cover authorization and competing claims.
2. **Observability**. Officers can inspect recorded rules, confidence and a trace under Check routing and SLA on eligible training cases. The word-similarity list is separate from vector retrieval. The English trace shows nine pipeline observations plus a sharing event. The second model call used fallback narration. The policy and mock delivery completed.
3. **Languages**. The optional AI draft check returns suggestions without creating a ticket. It does not change the selected category without a click. Synthetic Marathi, Hindi and English audio went through the voice route and Gemini classification. Each produced C004 and the requested language. This small check cannot establish real-world dialect accuracy. Guided prompts and receipt questions remain rule-based.
4. **Intervention**. The test indexed four resolved precedents out of 800 records. C004 used GRV-00016 as a proposed intervention after same-category matching, with a provisional minimum similarity of 0.65. Proposal acceptance requires human verification. The clock was invoked twice in an isolated database, yielding one supervisor alert, a successful mock delivery and one receipt update. No production scheduler was enabled.
5. **Rehearsal**. In a fresh disposable run, two water reports received separate receipts and a common candidate group. A synthetic C010 wire hazard stayed masked in review. A seeded response entered DISPUTED on its original reference. These are separate checks. The English link covers the first water report only.

## Reproduction

The following commands are for PowerShell. Keep private configuration local. The live checks use billable provider APIs on synthetic data. Rehearsals do not automatically make any traces public.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:db

$env:PAPER_PROVIDERS='1'
node --env-file=.env.local --import tsx Other_Files/scripts/verify-voice.ts
node --env-file=.env.local --import tsx Other_Files/scripts/portals.ts verify-agent
```

For interactive synthetic testing, use a fresh shell and stop any existing training coordinator first. Set PAPER_PROVIDERS=1 and PAPER_HISTORY_LIMIT=4 in the process and launch with `node --env-file=.env.local --import tsx Other_Files/scripts/portals.ts all --dev`. The QA flag PAPER_QA=1 deliberately disables interactive providers. When enabled, the interactive system sends complaint data to configured providers. Never enter personal data into training. For the full 800 rows, use [the current rehearsal commands](LIVE_UI_AUDIT.md). Valid cached embeddings are reused for identical batches. The default local history starts without embeddings. Hosted seeding is independent.

## Rollout

Apply 202612270004_recurrence.sql after the previous delivery, alerts and brief migrations in approved staging. Do not install Other_Files/scripts/paper-intake.sql there. It is only for the disposable local database. Check grants and background delivery separately. Confirmed incidents count once for recurrence. Where the locality is missing, taluka-only recurrence remains less precise. Evaluate forecast accuracy and confirm actual recipients before a district pilot.
