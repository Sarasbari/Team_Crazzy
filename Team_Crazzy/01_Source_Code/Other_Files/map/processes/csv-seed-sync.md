---
type: process
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
consumes: [../objects/domain/category-master.md, ../objects/domain/department.md]
produces: [../objects/domain/grievance.md]
description: Shared verified CSV loader powering CLI seed-csv, system/seed-status re-import, and sequence sync.
---

# csv-seed-sync

Reads the three verified repository CSVs (`20` departments, `30` categories, `800` history rows) through one shared loader (`Backend/lib/db/seed-loader.ts`) and synchronizes Postgres + `grievance_id_seq`.

## Input → Movement → Output

Repository CSVs in `Database/data/` enter `loadVerifiedSeedDataset()` where counts, enums, and Nanded location normalization are validated. `upsertVerifiedSeedDataset()` upserts `departments`, `category_master`, `locality_aliases`, and batched `grievances` (`100`/batch), then invokes `sync_grievance_sequence` so live inserts start at `GRV-00801+`.

## Why this shape

- Previously duplicated across `Other_Files/scripts/seed-csv.ts` and `POST /api/v1/system/seed-status`; sharing `seed-loader.ts` eliminates schema/workflow-stage drift.

## Steps

1. Parse and validate `20` departments, `30` categories, `800` history rows (`Backend/lib/db/seed-loader.ts:134`).
2. Upsert `departments`, `category_master`, `locality_aliases`, and `grievances` (`Backend/lib/db/seed-loader.ts:226`).
3. Call `sync_grievance_sequence` RPC (`Backend/lib/db/seed-loader.ts:269`).
4. Invoked either via `npm run seed:csv` (`Other_Files/scripts/seed-csv.ts`) or `POST /api/v1/system/seed-status` (`Frontend/app/api/v1/system/seed-status/route.ts:55`).

## If you change this

- **Hits:** [category-master](../objects/domain/category-master.md), [department](../objects/domain/department.md), [system-routes](../objects/api/system-routes.md), [settings-modal](../objects/ui/settings-modal.md)
- **Does not hit:** Live `data_origin='LIVE'` grievance rows

## Surfaces

| Surface | Role |
|---|---|
| CLI (`npm run seed:csv`) | Initial DB seed and `--dry-run` validation |
| Settings Modal (`CSV Import` tab) | Inspects counts and triggers `POST /system/seed-status` |

## See

- Objects: [category-master](../objects/domain/category-master.md), [system-routes](../objects/api/system-routes.md)
- Source: [seed-loader.ts](../../../Backend/lib/db/seed-loader.ts)
