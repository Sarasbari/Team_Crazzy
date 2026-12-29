# Extension Schema Migration Plan

**Status:** Proposed only — not applied to the database.

Context: [extension.md](extension.md) describes the planned seven extensions. Most of their behavior is already represented by existing tables and RPCs. This document records the minimal additional schema needed if we decide to implement the remaining gaps later.

## Scope

Only these gaps need new database objects:

1. A real versioned policy registry (`policy_versions`) and per-grievance form answers (`grievances.custom_fields`).
2. Explicit task dependency edges (`task_dependencies`) so linked tasks and dependency loops can be modeled.

Everything else in `extension.md` maps to existing schema and does not require a migration unless an exact table/column contract is required later.

## Existing Coverage (No New Tables Required)

| Extension requirement | Existing schema/code |
|---|---|
| Prompt injection and role enforcement | `resolution_members.role`, `runPreLlmSafetyScreen`, `action_logs` (`PROMPT_INJECTION_BLOCKED`) |
| Evidence fields | `media_objects`, `resolution_proof`, `resolution_site_reports`, `repair_clips`, `media_entity_links`, `case_intake_private` |
| Drafts, retries, reminders | Browser IndexedDB drafts, `action_logs.idempotency_key` + `create_intake`, `resolution_replays`, `resolution_cases.reminder_at`, `resolution_messages`, `resolution_tick`, `notification_outbox` |
| Hotspot/duplicate grouping | `incident_groups`, `incident_members`, `resolution_orders.predecessor`, `count_recurrences`, `resolution_site_reports` coordinates, `resolution_workspace` hotspot/nearby logic, `monitor_deadlines` |
| Reopening and escalation audit | `DISPUTE`/`APPEAL`/`REWORK`, `resolution_cases.cycle`, `grievance_appeals`, `resolution_cases.escalated`, `resolution_events`, tiered `monitor_deadlines` alerts deduped through unique `action_logs.idempotency_key` |

Literal names from `extension.md` that are **not** present today: `task_transfers`, `evidence` (unified table), `drafts`, `reminders`, `client_submission_id`, `hotspot_alerts`, `cases.location`, `cases.incident_id`, `escalation_level`, `escalations`. These are optional if exact schema naming is not required.

## Proposed DDL

Suggested future migration filename: `supabase/migrations/202612290001_extension_schema.sql`.

```sql
-- 1. Versioned policy registry and live form data.
create table if not exists public.policy_versions (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  active boolean not null default false,
  rules jsonb not null default '{}'::jsonb,
  form_fields jsonb not null default '[]'::jsonb,
  created_by uuid references public.resolution_members(id) on delete set null,
  created_at timestamptz not null default now(),
  activated_at timestamptz
);

create unique index if not exists policy_versions_single_active
  on public.policy_versions ((active))
  where active;

alter table public.grievances
  add column if not exists policy_version integer references public.policy_versions(version),
  add column if not exists custom_fields jsonb not null default '{}'::jsonb;

-- Optional only if an external contract requires the exact name.
-- `grievances.created_at` already serves as the submission timestamp.
-- alter table public.grievances add column if not exists submitted_at timestamptz;

-- 2. Explicit dependency edges between resolution tasks.
create table if not exists public.task_dependencies (
  task_id uuid not null references public.resolution_tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.resolution_tasks(id) on delete cascade,
  created_by uuid references public.resolution_members(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);

create index if not exists task_dependencies_depends_on
  on public.task_dependencies (depends_on_task_id);

-- Match the project's RLS/privilege pattern.
alter table public.policy_versions enable row level security;
alter table public.task_dependencies enable row level security;
revoke all on public.policy_versions, public.task_dependencies from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.policy_versions, public.task_dependencies to service_role;
  end if;
end $$;
```

## Important Notes

- Do **not** add a foreign key from `resolution_cases.policy_version` to `policy_versions.version` yet. That existing column stores `resolution_policies.revision` (district response-hours policy), not the new general policy version.
- Existing grievance rows remain valid because both new `grievances` columns are nullable/defaulted.
- `task_dependencies` prevents direct self-dependencies; cycle detection (`A → B → A`) must be enforced in application/RPC logic before inserting.
- The documented `clock.now()` requirement is an application/clock-abstraction change, not part of this migration.
- If later needed, optional follow-up columns/tables (`drafts`, `reminders`, `hotspot_alerts`, `escalations`, `escalation_level`, `client_submission_id`, etc.) should be added only against a concrete requirement.
