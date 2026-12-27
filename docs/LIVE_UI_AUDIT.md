# Paper City live rehearsal · 27 December 2026

**HackFusion 91/100. Nanded deployment readiness 62/100.** My assessment against the supplied PS. Recommend a supervised demonstration. Hold resident intake until district controls and delivery have been tested.

## What happened in Chrome

The real Paper City screens used a disposable local PGlite database, training identities, synthetic reports, Gemini, Sarvam and private Langfuse observations. No district system received a complaint. Steps below are ordered for presenting the demo. References belong to this run only.

| Scenario | Observed result | Evidence limit |
|---|---|---|
| Marathi voice | Citizen → Report → dictate → AI draft → confirm. GRV-00804 reached D002. GRV-00806 retained the five-day interruption and 400 families in the transcript, C004, high urgency, 0.98 model confidence. Officer review protected the duplicate decision. | Synthetic speech through a virtual mic. Confidence is model output. No rural field or Hindi speech benchmark. |
| Protected hazard | C010 exposed wire GRV-00803 entered restricted human review. Officer saw a masked referral. Inspector search returned no match. | Citizen browser timed out under load. The persisted result was verified from staff screens. This does not establish isolation for every role. |
| Duplicate incident | Officer → Check routing and SLA → Link reports. Kinwat pothole reports GRV-00801 and GRV-00802 kept separate references under INC-00001. | Same training persona in separate tabs. Independent delivery to two residents remains untested. |
| Early escalation | GRV-90001 was seeded with 20 hours remaining. Two officer checks invoked the deadline monitor and produced one supervisor alert with mock delivery. | Artificial clock fixture tagged LIVE inside the disposable database only. Manual invocation proves neither a running scheduler nor prediction accuracy. |
| Dispute and appeal | GRV-00016 became Disputed. For GRV-00804 the department accepted and allocated work, crew started and uploaded before/after cards, officer verified completion, citizen selected Still unresolved, officer saw Appeal with reinspection and rework on the original ID. | Simulated workers, synthetic evidence cards. Appeal returned the case to review. No actual repair was verified. |

The administrator overview showed 807 reports including the clock fixture and six new reports, one dispute and one appeal. Its priority count showed zero. The following retest supersedes this observation.

## Retest after the approved sandbox reset

The old workspace list did not include admin focus. Migration 202612270005_collector_alerts.sql derives the admin list from current monitor events for eligible active cases. The district count is independent of filters and the top ten links. An unavailable feed shows a dash. The count tracks escalated cases, not delivery acknowledgements.

A fresh local judge database showed zero alerts before the deadline check and one afterward. The administrator opened the supervisor alert for GRV-90001 and saw D001 and the deadline. The integration test checked repeat processing, district isolation, protected status and a changed deadline. Hosted migration remains pending.

The fresh sandbox reuses reference numbers. The original public traces retain the old references. The new GRV-00801 was a four-message pipe leak with a synthetic photo and WebM clip. Gemini suggested C003 at 98% confidence. The browser confirmed receipt and checked the 390px layout. Staff assistants answered from authorized case data across four roles. These are local prompts, not independent AI decisions.

## Retrieval

[Category breakdown and all 24 first-place misses](history-audit.json). All 800 rows had 768-dimensional vectors. The seed has 690 distinct complaint texts. The 127 protected rows use category and subcategory surrogates, keeping their original text out of batch embedding. The 673 remaining inputs use complaint text without appended labels. Repeated inputs reuse vectors.

The local match_similar_grievances function retrieved five other records per query. Across 4,000 results there were zero self matches and zero protected results. Only ordinary queries count toward relevance.

| Same-category proxy | Result |
|---|---|
| First result | 649/673 (96.4%) |
| At least one in five, including a different text | 673/673 |
| Matching results among all five | 3,237/3,365 (96.2%) |
| At least one same-category outcome in five | 663/673 (98.5%) |

435 records have eligible outcomes. C004 matched first in 26/31 and C027 in 17/21. Only 14/21 C027 queries found a matching outcome. Inspect those misses before tuning thresholds. This is leave-one-out retrieval on templated history. Similar category does not establish a correct intervention. Live intake also transforms complaint text before retrieval. Test fresh Marathi, Hindi and English paraphrases with blinded human relevance judgments next.

## Narration and traces

The first voice run hit a narration timeout. Bounded retry and response checks preserve deterministic acknowledgement when the provider fails or invents case IDs, an assignment or a closure. Local training has a longer time budget. A later explanation confused backlog with sample size. The revised prompt receives only the SLA risk band from those statistics. GRV-00806 returned fallback=false and cited the two earlier reports as possible duplicates. Langfuse returned eight observations including retrieval, policy and narration. The decision required review.

The [earlier public English trace](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/45782951aca5215c3ca825aa47891faf) still shows four indexed examples and fallback. [Public Marathi judge trace](https://cloud.langfuse.com/project/cmx2ujl48026vad0dhooc8pcs/traces/8a53d68e04b0747358e62bac561eb814) was reviewed and verified signed out after the rehearsal. Other new traces remain private.

## Scoring

| Judge dimension | Points | Remaining concern |
|---|---:|---|
| Intake and policy | 27/30 | Field speech, timeout recovery, broader confidentiality checks |
| Case memory and duplicates | 18/20 | Unseen language and independent recipients |
| Prediction and action | 17/20 | Historical backtesting and unattended execution |
| Observability | 14/15 | Original scoring preceded publication of the Marathi trace |
| UI, citizen recourse and oversight | 15/15 | Required actions demonstrated with simulated delivery allowed by the PS |

Collector rubric gives 17/20 for access, 16/20 for accountability, 12/20 for confidentiality and identity assurance, 9/20 for operational delivery and 8/20 for field evidence. Before a pilot, verify authenticated role boundaries and receipt recovery, prove scheduled escalation with acknowledged delivery to named owners, and run a supervised multilingual field sample with independent outcome review.

## Repeat in an isolated PowerShell session

Use synthetic data only. Uncached embeddings and new provider requests may incur charges. Leave PAPER_QA disabled. Use a fresh coordinator with its ports free.

```powershell
$env:PAPER_PROVIDERS='1'
$env:PAPER_HISTORY_LIMIT='800'
$env:PAPER_JUDGE='1'
$env:PAPER_NO_OPEN='1'
node --env-file=.env.local --import tsx scripts/validate-history.ts
node --env-file=.env.local --import tsx scripts/portals.ts all --dev
```

Use the URLs printed at startup. The benchmark writes docs/history-audit.json. The local vector cache lives in .next/paper-vectors. The browser rehearsal was performed interactively with Playwright. The benchmark command alone does not repeat those UI actions.
