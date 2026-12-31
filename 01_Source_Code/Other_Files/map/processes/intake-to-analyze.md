---
type: process
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
consumes: [../objects/api/grievance-routes.md, ../objects/engines/safety-gate.md, ../objects/engines/policy-gate.md, ../objects/engines/rag-dup-sla.md]
produces: [../objects/domain/grievance.md, ../objects/domain/incident-group.md, ../objects/domain/audit-outbox.md]
description: Persist-first grievance intake through safety screen, 2-call Gemini, policy gate, RAG/dup/SLA, and tx.
---

# intake-to-analyze

Citizen submits complaint text (or voice transcript), persists `GRV-00801+` before AI runs, then executes the bounded 6-stage analysis pipeline.

## Input → Movement → Output

Citizen complaint + optional taluka/locality enter `POST /api/v1/grievances`, committing a `Submitted` row before any LLM call. `POST /api/v1/grievances/[id]/analyze` then executes pre-LLM safety screening, Gemini Call 1, `category_master` policy override, 768d embedding + RAG/duplicate/SLA engines, optional auto-assign tx, and Gemini Call 2. The run outputs an updated `grievance` row, `action_logs`, optional `incident_members`, and a Langfuse trace.

## Why this shape

- Separating DB insert from AI execution prevents lost complaints if Gemini, Sarvam, or serverless functions time out (`ADR-02`).

## Steps

1. Optional STT via `POST /api/v1/intake/voice` with `audioDuration` container validation (`Frontend/app/api/v1/intake/voice/route.ts:15`, `Backend/lib/ai/audio.ts:4`).
2. Persist-first insert (`GRV-00801+`, `ANALYSIS_PENDING`, `identity_hiding=true`) via `create_intake` RPC + `x-receipt-token` (`Frontend/app/api/v1/grievances/route.ts:20`).
3. Claim `analysis_claim` lock (`POST /analyze`) and run pre-LLM safety screen + prompt-injection audit log (`Frontend/app/api/v1/grievances/%5Bid%5D/analyze/route.ts:15`, `Backend/lib/orchestrator/analyze.ts:72`).
4. Gemini Call 1 extract/triage (`Backend/lib/orchestrator/analyze.ts:145`); on failure, persist `FAILED_ANALYSIS` and return gracefully.
5. Category lookup + initial `evaluateDeterministicPolicy` (`Backend/lib/orchestrator/analyze.ts:247`), then 768d embed + concurrent Top-5 RAG, duplicate linking, and SLA risk (`Backend/lib/orchestrator/analyze.ts:293`).
6. Final `evaluateDeterministicPolicy` (`Backend/lib/orchestrator/analyze.ts:356`), Gemini Call 2 / deterministic fallback (`Backend/lib/orchestrator/analyze.ts:405`, `Backend/lib/ai/gemini.ts:314`), atomic `finish_analysis` RPC (`Backend/lib/orchestrator/analyze.ts:441`), and outbox dispatch (`Backend/lib/orchestrator/analyze.ts:492`).
7. Routine information requests are answered through `auto_resolve_case` as `AI_SYSTEM` and wait for the citizen (`ADR-11`); intake and case updates write simulated email/WhatsApp rows.

## If you change this

- **Hits:** [orchestrator](../objects/engines/orchestrator.md), [grievance-routes](../objects/api/grievance-routes.md), [citizen-flow](../objects/ui/citizen-flow.md), `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/hardening.test.ts`, `Other_Files/tests/integration/db.test.ts`
- **Does not hit:** `officer-unmask` flow

## Surfaces

| Surface | Role |
|---|---|
| Citizen Step 1 -> Step 2 | Triggers `POST /grievances` then `POST /analyze` |
| Langfuse | Receives root trace `nivaran_grievance_analyze` via `after()` |

## See

- Objects: [grievance](../objects/domain/grievance.md), [orchestrator](../objects/engines/orchestrator.md)
- Source: [analyze.ts](../../../Backend/lib/orchestrator/analyze.ts)
