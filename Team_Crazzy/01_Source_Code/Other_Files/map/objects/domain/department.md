---
type: object
cluster: domain
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Database/data/department_directory.csv
description: Authoritative D001-D020 department directory and native mock webhook endpoints.
---

# Department

Twenty Nanded District departments (`D001`–`D020`) with synthetic contact metadata (`is_real_contact=false`) and unique `MOCK-WEBHOOK-D001`..`D020` receivers.

## Why this shape

- Keeps department routing and mock webhook dispatch self-contained inside Postgres/Next.js without external `n8n` tunnel failures (`ADR-07`).
- `D009` has 0 mapped categories in `category_master` but remains valid in `departments` and reassign dropdowns.

## Shape

- `DepartmentRow`: `department_id`, `department_name`, `mock_webhook_id` (`UNIQUE`), `is_real_contact`.
- Validated by `departmentIdSchema` and `mockWebhookIdSchema` (`D001`–`D020` only).

Citations: `Backend/lib/db/types.ts:10`, `Database/supabase/migrations/202612150001_init_nivaran_schema.sql:11`.

## Connected to

- **owns:** `mock_webhook_id` targets
- **joins:** [category-master](category-master.md), [grievance](grievance.md), [audit-outbox](audit-outbox.md)
- **looks-like-but-is-not:** `contact_email_demo` is synthetic (`.invalid`) and never receives real emails.

## If you change this

- **Hits:** `Backend/lib/schemas/common.ts` (`departmentIdSchema`, `mockWebhookIdSchema`), [csv-seed-sync](../../processes/csv-seed-sync.md), [officer-console](../ui/officer-console.md) reassign select
- **Does not hit:** Pre-LLM safety regex rules

## Surfaces

| Surface | Role |
|---|---|
| Officer Queue Service | Supplies department list & resolves `mock_webhook_id` |
| `assign_grievance_tx` RPC | Validates department exists before committing assignment |

## See

- Source: [department_directory.csv](../../../../Database/data/department_directory.csv)
- Types: [types.ts](../../../../Backend/lib/db/types.ts)
