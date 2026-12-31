---
type: object
cluster: domain
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Backend/lib/engines/duplicates.ts
description: Audit-preserving incident groups and weighted duplicate member links (INC-xxxxx).
---

# Incident Group

Cross-language duplicate/recurrence cluster (`incident_groups` + `incident_members`) linking distinct `GRV-` records without deleting or merging complaints.

## Why this shape

- Separate citizen reports of the same issue must retain distinct tracking IDs (`GRV-`) and auditable `CANDIDATE` / `CONFIRMED` / `REJECTED` officer link statuses.

## Shape

- `IncidentGroupRow`: `incident_id`, `category_id`, `normalized_locality`, `normalized_taluka`, `case_count`, `risk_band`.
- `IncidentMemberRow`: composite PK `(incident_id, grievance_id)`, `score_total`, `score_s`, `score_g`, `score_t`, `link_status`.

Citations: `Backend/lib/db/types.ts:75`, `Backend/lib/db/types.ts:86`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:87`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:98`.

## Connected to

- **joins:** [grievance](grievance.md), [rag-dup-sla](../engines/rag-dup-sla.md)
- **looks-like-but-is-not:** Not a merge/deduplication tombstone — member rows remain independent grievances.

## If you change this

- **Hits:** [rag-dup-sla](../engines/rag-dup-sla.md), [officer-routes](../api/officer-routes.md) (`PATCH /api/v1/incidents/[id]/members`), [officer-console](../ui/officer-console.md)
- **Does not hit:** Citizen Step 1–3 UI

## Surfaces

| Surface | Role |
|---|---|
| Duplicate Engine | Creates groups and links `CANDIDATE` rows (`D >= 0.70`) |
| Officer Console | Confirms or rejects links via `PATCH /incidents/[id]/members` |

## See

- Source: [duplicates.ts](../../../../Backend/lib/engines/duplicates.ts)
- Types: [types.ts](../../../../Backend/lib/db/types.ts)
