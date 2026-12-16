---
type: process
status: verified
verified_at: 2026-12-16
git_ref: f483d31+working-tree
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

1. Optional STT via `POST /api/v1/intake/voice` (`src/app/api/v1/intake/voice/route.ts:13`).
2. Persist-first insert (`GRV-00801+`, `ANALYSIS_PENDING`) in `POST /api/v1/grievances` (`src/app/api/v1/grievances/route.ts:43`).
3. Pre-LLM safety screen + prompt-injection audit log (`src/lib/orchestrator/analyze.ts:75`).
4. Gemini Call 1 extract/triage (`src/lib/orchestrator/analyze.ts:110`); on failure, persist `FAILED_ANALYSIS` and return gracefully (`src/lib/orchestrator/analyze.ts:154`).
5. Category lookup + initial `evaluateDeterministicPolicy`, then 768d embed + concurrent Top-5 RAG, duplicate linking, and SLA risk (`src/lib/orchestrator/analyze.ts:271`).
6. Final `evaluateDeterministicPolicy`; Gemini Call 2 starts immediately, overlapping the persist/`assign_grievance_tx`/outbox dispatch (`src/lib/orchestrator/analyze.ts:382`). Call 2 is skipped for the deterministic narrator once Call 1 has used 7s and is capped at 6s (`src/lib/ai/gemini.ts:306`). The function awaits Call 2 (`src/lib/orchestrator/analyze.ts:520`) and webhook delivery before returning, so both are durable.

## If you change this

- **Hits:** [orchestrator](../objects/engines/orchestrator.md), [grievance-routes](../objects/api/grievance-routes.md), [citizen-flow](../objects/ui/citizen-flow.md), `tests/verify-m4.test.ts`, `tests/integration/db.test.ts`
- **Does not hit:** `officer-unmask` flow

## Surfaces

| Surface | Role |
|---|---|
| Citizen Step 1 -> Step 2 | Triggers `POST /grievances` then `POST /analyze` |
| Langfuse | Receives root trace `nivaran_grievance_analyze` via `after()` |

## See

- Objects: [grievance](../objects/domain/grievance.md), [orchestrator](../objects/engines/orchestrator.md)
- Source: [analyze.ts](../../src/lib/orchestrator/analyze.ts)
