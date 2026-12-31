---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Backend/lib/engines/policy.ts
description: Deterministic Category Master policy evaluator overriding LLM routing, priority, and auto-closure.
---

# Policy Gate

Pure decision engine (`evaluateDeterministicPolicy`) enforcing `C001`–`C030` rules and `ADR-09` (`auto_close_blocked: true`).

## Why this shape

- Moved out of `constants/` into `engines/` so domain policy logic sits beside `rag.ts`, `duplicates.ts`, and `sla.ts`.
- Never writes `'UNCLASSIFIED'` into `category_id` (`NULL` FK + `workflow_stage='UNCLASSIFIED'`).

## Shape

- Returns `DeterministicPolicyDecision`: `category_id`, `department_id`, `sla_days`, `priority`, `sensitive`, `identity_hiding`, `workflow_stage`, `auto_close_blocked: true`, `reasons`.
- `resolution_eligible` feeds [auto-resolution.ts](../../../../Backend/lib/engines/auto-resolution.ts) (`ADR-11`): a fixed answer the citizen confirms or disputes. The AI still never closes a case.
- Forces `REVIEW_PENDING` if `sensitive`, `llmConfidence < 0.7`, `hasHighConfidenceDuplicate`, or `C028`/`C029`.

Citations: `Backend/lib/engines/policy.ts:10`, `Backend/lib/engines/policy.ts:15`, `Backend/lib/engines/policy.ts:33`.

## Connected to

- **joins:** [category-master](../domain/category-master.md), [safety-gate](safety-gate.md), [orchestrator](orchestrator.md)
- **looks-like-but-is-not:** Cannot be overridden by LLM `urgency_candidate` when `sensitive=true`.

## If you change this

- **Hits:** [orchestrator](orchestrator.md), `Other_Files/tests/smoke-m2.test.ts`, `Other_Files/tests/verify-m4.test.ts`
- **Does not hit:** Supabase schema directly unless adding new `workflow_stage` enum values

## Surfaces

| Surface | Role |
|---|---|
| `analyze.ts` | Called twice (pre-RAG initial policy & post-dup final action gate) |

## See

- Source: [policy.ts](../../../../Backend/lib/engines/policy.ts)
