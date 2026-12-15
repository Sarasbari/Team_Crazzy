---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/lib/engines/duplicates.ts
description: Top-5 pgvector RAG, zero-coordinate duplicate scoring (0.60S+0.25G+0.15T), and n>=10 SLA risk engine.
---

# RAG, Duplicate & SLA Engines

Three bounded deterministic intelligence modules backed by Postgres/pgvector RPCs (`rag.ts`, `duplicates.ts`, `sla.ts`).

## Why this shape

- CSVs have zero coordinates (`ADR-05`), so geographic score `G` uses normalized Nanded locality (`1.0`), taluka (`0.5`), or different (`0.0`), omitting `G` cleanly when location is absent (`0.80S + 0.20T`).
- SLA engine refuses fake percentages when department resolved count `n < 10` (`LIMITED_HISTORY`, e.g., `D019` `n=7`).

## Shape

- `retrieveSimilarCases`: Top-5 cosine search via `match_similar_grievances` (`include_sensitive: false`).
- `evaluateAndLinkDuplicates`: `14d` active incident window + `90d` recurrence counter; bands `>=0.70` candidate, `>=0.85` high-confidence; cross-taluka (`G=0.0`) never auto-grouped.
- `computeDepartmentSlaRisk` / `evaluateSlaBandFromStats`: outputs `HIGH | MEDIUM | LOW | LIMITED_HISTORY` with exact denominators.

Citations: `src/lib/engines/rag.ts:40`, `src/lib/engines/duplicates.ts:39`, `src/lib/engines/duplicates.ts:67`, `src/lib/engines/duplicates.ts:103`, `src/lib/engines/sla.ts:14`, `src/lib/engines/sla.ts:76`.

## Connected to

- **joins:** [incident-group](../domain/incident-group.md), [orchestrator](orchestrator.md), [officer-routes](../api/officer-routes.md)
- **looks-like-but-is-not:** Public RAG excludes `sensitive=true` rows; officer `/similar` route also short-circuits sensitive cases to `[]`.

## If you change this

- **Hits:** `supabase/migrations/202612150002_rpc_and_functions.sql`, `src/lib/services/officer-queue.ts`, `src/lib/constants/nanded.ts`, `tests/smoke-m2.test.ts`, `tests/verify-m4.test.ts`
- **Does not hit:** Citizen Step 1 intake

## Surfaces

| Surface | Role |
|---|---|
| `analyze.ts` | Runs RAG, duplicate linking, and SLA assessment |
| `officer-queue.ts` | Caches SLA risk per `(department_id, sla_days)` |

## See

- RAG: [rag.ts](../../../src/lib/engines/rag.ts)
- Duplicates: [duplicates.ts](../../../src/lib/engines/duplicates.ts)
- SLA: [sla.ts](../../../src/lib/engines/sla.ts)
