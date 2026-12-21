# Phase 6 Paper City portal audit

The five local portals use one disposable database. The three CSV files supply 20 departments, 30 categories and 800 historical reports. The launcher derives training identities, resident associations and work queues. Counts overlap across roles. Historical reports do not include photographs.

| Portal | Starting view | Verified workflows |
| --- | --- | --- |
| Citizen | 12 eligible reports in My Cases | File a complaint with location and evidence, find it on the dedicated page, view progress and confirm a repair. Read a notice published by the administrator. |
| Officer | 800 district reports | Inspect routing and SLA risk, assign a case, review evidence and verify the repair. Database tests cover linking related reports, preserving both receipts and denying protected or unrelated links. |
| Department | 79 Water Supply cases | Accept, allocate, review quality and select a different department lead. |
| Worker | 10 assigned jobs | Start work, add before and after evidence, submit for review and change to the D003 crew. The separate resolution rehearsal covers offline recovery. |
| Administrator | 800 district records | Check totals, propose a policy as Dev, approve as Asha and publish a village notice. |

## Regression coverage

Chrome verified playback of the original Paper City film, pause on reduced motion and replay of the four staff scenes. The citizen account suite also covered sign-in, residence review, profile moves, case sharing and withdrawal, collective feedback, nearby search, Ask Nivaran, inbox preferences, village moderation and PIN-unlocked drafts. My Cases now opens the draft panel after the form mounts. The protected receipt check expects the server to refuse association and confirms the saved-case count stays unchanged.

## Repeat the checks

1. Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:portals` and `npm run test:db`.
2. In a separate PowerShell terminal set `$env:PAPER_QA="1"` and `$env:PAPER_NO_OPEN="1"`, then run `npm run demo:all`. This uses ports 3600 through 3604 and coordinator 3596.
3. In a second terminal set `$env:PAPER_QA="1"` and `$env:PORTAL_BASE="3600"`, then run `npm run test:portals:smoke` against the fresh QA instance. It checks all five role portals, injected sessions, persona isolation and gateway boundaries without writing data.
4. With that same QA flag set, run `npm run demo:reset` to discard QA changes. Run `PORTAL_BASE=3600 PROFILE=smoke npm run loadtest` to verify the k6 wiring, then `PORTAL_BASE=3600 npm run loadtest` for the read-only load profile. See [tests/portals/README.md](../tests/portals/README.md) for profiles, write opt-in and tuning. Opening each page does not cover every possible action.
5. After stopping the QA launcher, set `$env:NIVARAN_QA_BUILD="staff"` and run `python -X utf8 tests/resolution_browser.py` for offline drafts, repair comparison, appeals and rework. Use a fresh terminal for the [regular five-tab demo](resolution_runbook.md).

## Evidence limits

Chrome tests use synthetic accounts, simulated coordinates and generated evidence. The separate citizen integration suite uses a loopback Google and phone fixture. The five demo tabs use automatic sign-in. Local duplicate suggestions compare words, location and time. An officer confirms incident membership. The default demo and QA runs do not establish live speech accuracy, cloud classification quality, delivery to a real device or physical GPS accuracy. The original Paper City scene and motion assets remain in use. No frame-by-frame comparison was performed.
