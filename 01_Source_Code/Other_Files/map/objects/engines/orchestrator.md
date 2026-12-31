---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Backend/lib/orchestrator/analyze.ts
description: Bounded 6-stage server orchestrator coordinating safety, 2 Gemini calls, policy, RAG/dup/SLA, and tx dispatch.
---

# Orchestrator

Single deterministic TypeScript pipeline (`analyzeGrievancePipeline`) running after persist-first insert (`ADR-01`, `ADR-06`).

## Why this shape

- Avoids multi-agent loops while bounding latency (max 2 Gemini calls: Call 1 extract/triage, Call 2 grounded rationale/ack); RAG/duplicate/SLA run concurrently, `finish_analysis` RPC commits state under `analysis_claim`, and Call 2 uses the deterministic narrator if Call 1 retried (`>=2`), `identity_hiding`, prompt injection, or elapsed time exceeds `CALL_2_SKIP_AFTER_MS`.
- Preserves complaint in `FAILED_ANALYSIS` if Gemini fails or returns invalid JSON.

## Shape

- Entry: `analyzeGrievancePipeline({ grievanceId, claim, requestOrigin, simulation })`.
- Stages: Pre-LLM Safety -> Gemini Call 1 -> Category Lookup -> 768d Embed + concurrent RAG/Duplicate/SLA -> Deterministic Action Gate -> Gemini Call 2 / deterministic fallback -> `finish_analysis` RPC (`p_claim` lease + `decision_evidence`) -> outbox dispatch.

Citations: `Backend/lib/orchestrator/analyze.ts:32`, `Backend/lib/ai/gemini.ts:131`, `Backend/lib/ai/gemini.ts:316`, `Database/supabase/migrations/202612160001_privacy.sql:60`.

## Connected to

- **joins:** [safety-gate](safety-gate.md), [policy-gate](policy-gate.md), [rag-dup-sla](rag-dup-sla.md), [telemetry](telemetry.md), [grievance-routes](../api/grievance-routes.md)
- **looks-like-but-is-not:** Not an autonomous multi-agent loop; every tool call and LLM invocation is bounded and traced under one root span.

## If you change this

- **Hits:** [intake-to-analyze](../../processes/intake-to-analyze.md), `Backend/lib/schemas/grievance.ts`, `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/integration/db.test.ts`
- **Does not hit:** Citizen Step 1 `POST /api/v1/grievances` (runs before orchestrator)

## Surfaces

| Surface | Role |
|---|---|
| `POST /api/v1/grievances/[id]/analyze` | Invokes orchestrator with `maxDuration = 60` |

## See

- Source: [analyze.ts](../../../../Backend/lib/orchestrator/analyze.ts)
- Gemini Client: [gemini.ts](../../../../Backend/lib/ai/gemini.ts)
