# Paper City | Implementation audit and rollout

> Historical audit. See [Agentic rehearsal](AGENTIC_REHEARSAL.md) for the current intake, provider tests, public trace and fourth migration.

The five portals keep the illustrated city, paper plane, newsroom, role navigation and existing case screens. The local rehearsal uses synthetic data. A pass here supports a supervised demonstration. It does not establish readiness for citizen data.

## Phase gates

| Phase | Change and audit | Residual risk |
| --- | --- | --- |
| 1. Scope and safeguards | Removed the tracked 20 MB installer, standalone cleanup demo, panel and launcher. Kept cleanup regression tests. Checked confirmation before filing, staff clearance, replay protection and workflow delivery records. Corrected the affected fixture and reran the database checks. | The confirmation signal records the client's assertion. Verify staff permissions on the target instance. The installer remains in Git history. |
| 2. Policy and alerts | Tested severity, urgency, stated population and recurrence, historical evidence, deadline monitoring, repeated execution and individual updates for confirmed incident members. Protected cases are excluded from sharing. | Reported impact is unverified. The forecast uses rules and historical durations. Eligibility for an automatic proposal still leaves resolution to a person. |
| 3. Citizen and officer journeys | Rehearsed a cancelled draft and a confirmed local report. Checked private receipt questions at mobile width. The officer sees decision evidence and unavailable assessments. | Guided prompts and receipt answers are rule-based. Training uses a limited category matcher and local similarity. Voice and hosted AI require separate checks. |
| 4. District operations | Checked briefing order, coverage calculations, case drill-down, print privacy, crew suggestions and field evidence screens. Reviewed five portals at 390 and 1440 pixels. | The three-item brief draws on authorized dashboard rows. Review the full queue for other overdue work. Crew suggestions depend on roster quality. |
| 5. Rehearsal | Ran typecheck, lint, automated application and database tests, portal smoke checks, map validation and a separate production build. | No hosted migrations, public sharing, scheduled jobs or real messages were activated. |

## Five-minute rehearsal

1. Open the citizen portal on port 3600. Type “Water supply has stopped near the school in Kinwat, affecting 120 households.” Check the draft, correct its location, cancel and then confirm once. Keep the receipt private.
2. Open the officer portal on 3601. Check the new reference, routing and evidence. Separately inspect a protected example and verify human review. Treat unavailable assessments as missing evidence.
3. Open the department on 3602 and field worker on 3603. Inspect an assigned case, deadline, suggested crew and proof requirements.
4. Open the district board on 3604. Select a case under **For your decision**, return to the board and inspect print preview. Compare inspection coverage with outcomes among inspected cases.
5. Return to a receipt awaiting a citizen response. Ask who owns it, then use the unresolved option to dispute the response. Verify reopening against the same reference. Asking a question alone changes nothing.

## Staging checklist

1. Back up the target and apply the existing migration chain followed by `202612270001_delivery.sql`, `202612270002_alerts.sql` and `202612270003_brief.sql` in order. Verify grants, protected records and duplicate-event suppression with synthetic cases.
2. Update API clients to send `x-citizen-confirmed: 1` after explicit confirmation on grievance submission or `confirmed: true` on training submission. Keep `NEXT_PUBLIC_FULL_COMMUNITY` unset for the focused village view. Set it to `true` at build time to restore the larger community interface.
3. Configure a trusted server URL in `NIVARAN_INTERNAL_ORIGIN` and the same private `MAINTENANCE_CRON_SECRET` on the server and monitor. Run one supervised `node Other_Files/scripts/monitor.mjs` process against the database-backed server. It calls the authorized maintenance GET and waits one minute between runs. Check alerts, outbox retries and receipt updates. Stop the process to pause polling.
4. Test Marathi, Hindi and English speech, retrieval, provider failure and human fallback. Inspect a synthetic trace for intake, retrieval, policy, decision and delivery. Check for personal data before sharing a judge-accessible trace. [Public Marathi judge trace](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/8a53d68e04b0747358e62bac561eb814) verified signed out. See [rehearsal](AGENTIC_REHEARSAL.md) for the separate dispatch example.
5. Before a district pilot, obtain the approved jurisdiction and escalation directory, validate local ownership with Nanded staff, agree on assisted or OTP intake, connect approved messaging and confirm delivery. Test access controls, retention and appeals with district staff. Government integrations and verified GIS boundaries remain outside this rehearsal.
