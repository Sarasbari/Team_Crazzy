---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-16
git_ref: f483d31+working-tree
entity: src/lib/orchestrator/analyze.ts
description: Bounded 6-stage server orchestrator coordinating safety, 2 Gemini calls, policy, RAG/dup/SLA, and tx dispatch.
---

# Orchestrator

Single deterministic TypeScript pipeline (`analyzeGrievancePipeline`) running after persist-first insert (`ADR-01`, `ADR-06`).

## Why this shape

- Avoids multi-agent loops while bounding latency (max 2 Gemini calls: Call 1 extract/triage, Call 2 grounded rationale/ack); RAG/duplicate/SLA overlap, Call 2 overlaps the DB writes, and Call 2 is swapped for the deterministic narrator when Call 1 runs long.
- Preserves complaint in `FAILED_ANALYSIS` if Gemini fails or returns invalid JSON.

## Shape

- Entry: `analyzeGrievancePipeline({ grievanceId, requestOrigin })`.
- Stages: Pre-LLM Safety -> Gemini Call 1 -> Category Lookup -> 768d Embed + parallel RAG/Duplicate/SLA -> Deterministic Action Gate -> (persist / `assign_grievance_tx` / outbox dispatch **in parallel with** Gemini Call 2) -> await both.

Citations: `src/lib/orchestrator/analyze.ts:37`, `src/lib/ai/gemini.ts:128`, `src/lib/ai/gemini.ts:308`.

## Connected to

- **joins:** [safety-gate](safety-gate.md), [policy-gate](policy-gate.md), [rag-dup-sla](rag-dup-sla.md), [telemetry](telemetry.md), [grievance-routes](../api/grievance-routes.md)
- **looks-like-but-is-not:** Not an autonomous multi-agent loop; every tool call and LLM invocation is bounded and traced under one root span.

## If you change this

- **Hits:** [intake-to-analyze](../../processes/intake-to-analyze.md), `src/lib/schemas/grievance.ts`, `tests/verify-m4.test.ts`, `tests/integration/db.test.ts`
- **Does not hit:** Citizen Step 1 `POST /api/v1/grievances` (runs before orchestrator)

## Surfaces

| Surface | Role |
|---|---|
| `POST /api/v1/grievances/[id]/analyze` | Invokes orchestrator with `maxDuration = 60` |

## See

- Source: [analyze.ts](../../../src/lib/orchestrator/analyze.ts)
- Gemini Client: [gemini.ts](../../../src/lib/ai/gemini.ts)
