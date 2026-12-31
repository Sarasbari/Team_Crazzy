---
type: object
cluster: domain
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Database/data/grievance_category_master.csv
description: Authoritative C001-C030 policy lookup table overriding LLM classification decisions.
---

# Category Master

Authoritative 30-row policy table (`C001`–`C030`) seeded from CSV into `category_master`, defining department routing, SLA days, and sensitive/identity-hiding rules.

## Why this shape

- LLM suggestions can drift or hallucinate urgency/routing; `category_master` provides deterministic SLA, department ownership, and safety flags (`C010`, `C017`, `C018`, `C026`, `C030`).

## Shape

- `CategoryMasterRow`: `category_id`, `responsible_department_id`, `sla_days`, `sensitive`, `identity_hiding`, `default_priority`, `auto_resolution_allowed`, `policy_note`.
- Constants `SENSITIVE_CATEGORY_IDS` mirror the 5 sensitive categories (`C010`, `C017`, `C018`, `C026`, `C030`).

Citations: `Backend/lib/db/types.ts:23`, `Backend/lib/constants/enums.ts:45`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:24`.

## Connected to

- **owns:** routing rules for `C001`–`C030`
- **owned-by:** [department](department.md) (via `responsible_department_id`)
- **joins:** [grievance](grievance.md), [policy-gate](../engines/policy-gate.md)
- **looks-like-but-is-not:** `auto_resolution_allowed` in CSV does NOT enable AI auto-closure on live cases (`ADR-09`); it only permits an answer awaiting citizen confirmation (`ADR-11`).

## If you change this

- **Hits:** [policy-gate](../engines/policy-gate.md), [csv-seed-sync](../../processes/csv-seed-sync.md), `Backend/lib/ai/gemini.ts` prompt table
- **Does not hit:** Citizen Step 1 form dropdowns (which read Nanded talukas/localities)

## Surfaces

| Surface | Role |
|---|---|
| `seed-loader.ts` | Reads CSV and upserts `category_master` |
| `analyze.ts` | Loads all 30 rows to validate Call 1 & run policy gate |

## See

- Source: [grievance_category_master.csv](../../../../Database/data/grievance_category_master.csv)
- Types: [types.ts](../../../../Backend/lib/db/types.ts)
