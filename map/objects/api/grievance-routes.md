---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/app/api/v1/grievances/route.ts
description: Public citizen grievance intake, tracking, patching, and AI analysis triggers.
---

# Grievance Routes

Public Next.js Route Handlers under `/api/v1/grievances*` enforcing persist-first creation, Postel ID normalization, redaction on read, and `maxDuration=60` analysis.

## Why this shape

- Splitting `POST /grievances` (DB insert `<2s`) from `POST /grievances/[id]/analyze` (`maxDuration=60`) guarantees No Silent Drops (`ADR-02`).

## Shape

- `POST /api/v1/grievances`: Zod validation + Nanded normalization + Postgres insert + `GRIEVANCE_SUBMITTED` audit row.
- `GET /api/v1/grievances/[id]`: Normalizes `"801"` -> `"GRV-00801"`; replaces `complaint_text` with `REDACTED_COMPLAINT_PLACEHOLDER` when `identity_hiding=true`.
- `PATCH /api/v1/grievances/[id]`: Updates citizen summary/location/missing fields.
- `POST /api/v1/grievances/[id]/analyze`: Sets `maxDuration = 60`, schedules `after()` Langfuse flush, runs `analyzeGrievancePipeline`.

Citations: `src/app/api/v1/grievances/route.ts:14`, `src/app/api/v1/grievances/[id]/route.ts:16`, `src/app/api/v1/grievances/[id]/route.ts:111`, `src/app/api/v1/grievances/[id]/analyze/route.ts:6`.

## Connected to

- **joins:** [grievance](../domain/grievance.md), [orchestrator](../engines/orchestrator.md), [citizen-flow](../ui/citizen-flow.md)
- **looks-like-but-is-not:** Officer mutations (`/assign`, `/review`, `/unmask`, `/similar`) live under the same URL prefix but require Officer auth ([officer-routes](officer-routes.md)).

## If you change this

- **Hits:** [citizen-flow](../ui/citizen-flow.md), `src/lib/schemas/grievance.ts`, `tests/smoke-m2.test.ts`, `tests/verify-m4.test.ts`
- **Does not hit:** Officer session cookies

## Surfaces

| Surface | Role |
|---|---|
| Citizen Step 1–3 | Calls `POST`, `POST /analyze`, `PATCH`, `GET` |
| Tests (`smoke-m2`, `verify-m4`) | Invokes handlers directly in-memory |

## See

- Create: [route.ts](../../../src/app/api/v1/grievances/route.ts)
- Read/Patch: [route.ts](../../../src/app/api/v1/grievances/%5Bid%5D/route.ts)
- Analyze: [route.ts](../../../src/app/api/v1/grievances/%5Bid%5D/analyze/route.ts)
