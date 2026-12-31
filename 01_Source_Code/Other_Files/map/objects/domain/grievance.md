---
type: object
cluster: domain
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Backend/lib/db/types.ts
description: Unified live and synthetic grievance record with nullable FKs and pgvector embedding.
---

# Grievance

Unified civic complaint record stored in `grievances` (`GRV-00001..GRV-00800` synthetic seed; `GRV-00801+` live).

## Why this shape

- Keeping `SYNTHETIC_DEMO` and `LIVE` rows in one table avoids RAG index drift (`ADR-03`).
- Nullable `category_id` and `department_id` FKs guarantee persist-first intake never crashes before AI classification (`ADR-04`).

## Shape

- `GrievanceRow` fields (`status`, `workflow_stage`, `priority`, `sla_days`, `sensitive`, `identity_hiding`, `ai_auto_closed`, `embedding`, `trace_id`), extended by `202612160001_privacy.sql` (`receipt_hash`, `analysis_claim`, `decision_evidence`).
- New LIVE rows default to `identity_hiding=true` until `finish_analysis` commits (`create_intake` RPC); `grievance_id_seq START 801` and strict `CHECK` constraints on `status` and `workflow_stage`.

Citations: `Backend/lib/db/types.ts:38`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:8`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:39`, `Database/supabase/migrations/202612160001_privacy.sql:2`, `Database/supabase/migrations/202612160001_privacy.sql:9`.

## Connected to

- **owns:** `action_logs`, `notification_outbox`
- **owned-by:** Citizen submitter / Officer queue
- **joins:** [category-master](category-master.md), [department](department.md), [incident-group](incident-group.md)
- **looks-like-but-is-not:** `workflow_stage = 'UNCLASSIFIED'` is NOT a `category_id` string; `category_id` remains `NULL`.

## If you change this

- **Hits:** [grievance-routes](../api/grievance-routes.md), [officer-routes](../api/officer-routes.md), [orchestrator](../engines/orchestrator.md), `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/integration/db.test.ts`
- **Does not hit:** `departments` table or Sarvam STT `keyterms`

## Surfaces

| Surface | Role |
|---|---|
| Citizen Flow | Writes on submit/patch; reads redacted track view |
| Officer Console | Reads queue; mutates via assign/review/unmask |
| AI Orchestrator | Updates triage, policy, vector, and rationale fields |

## See

- Source: [types.ts](../../../../Backend/lib/db/types.ts)
- Schema: [202612150001_init_nivaran_schema.sql](../../../../Database/supabase/migrations/202612150001_init_nivaran_schema.sql) · [202612160001_privacy.sql](../../../../Database/supabase/migrations/202612160001_privacy.sql)
