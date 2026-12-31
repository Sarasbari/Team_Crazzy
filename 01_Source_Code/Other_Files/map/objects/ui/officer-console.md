---
type: object
cluster: ui
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Frontend/components/officer/officer-console.tsx
description: Officer console with shared report paging, sensitive unmask, incidents and audit drawer.
---

Queue and Insights use the [shared report pager](../../../../Frontend/components/ui/report-pager.tsx). The [managed resolution desk](../../../../../02_Documentation/reference/resolution_runbook.md) is a separate optional workspace for five roles.

[Parallel tasks and outcome measures](../../../../Frontend/components/resolution/operations.tsx) use the scoped resolution API. [Administrative access](../../../../Frontend/components/resolution/access.tsx) handles expiring credentials and masked audit downloads.

# Officer Console

Sanitation work uses the [managed resolution workflow](../../../../../02_Documentation/reference/resolution_runbook.md).

Master-detail triage workspace split into focused components (`officer-auth-gate.tsx`, `kpi-filter-bar.tsx`, `queue-list-pane.tsx`, `grievance-detail-card.tsx`, `incident-rag-card.tsx`, `action-audit-drawer.tsx`).

## Why this shape

- Breaking out sub-panels isolates Standard vs Sensitive rendering, keeps `useEffect` strictly for async fetches (`queue` + `similar`), and clears selection state directly in `handleSelectItem`.

## Shape

- Auth gate: `OfficerAuthGate` exchanges `OFFICER_DEMO_TOKEN` for HttpOnly session cookie.
- Master pane: 5 KPI filter chips (`Needs Review`, `SLA Risk`, `Sensitive`, `Repeat Issues`, `All`) + collapsible Taluka Hotspots + `Cmd/Ctrl+K` search list.
- Detail stack: `GrievanceDetailCard` (redacted unmask morph box or 2-col text + SLA banner) -> `IncidentRagCard` -> `OfficerActionBar` + `Audit & Trace` drawer.

Citations: `Frontend/components/officer/officer-console.tsx:26`, `Frontend/components/officer/officer-auth-gate.tsx:12`, `Frontend/components/officer/kpi-filter-bar.tsx:19`, `Frontend/components/officer/queue-list-pane.tsx:21`, `Frontend/components/officer/grievance-detail-card.tsx:33`, `Frontend/components/officer/incident-rag-card.tsx:23`, `Frontend/components/officer/action-audit-drawer.tsx:56`.

## Connected to

- **owned-by:** [app-shell](app-shell.md)
- **joins:** [officer-routes](../api/officer-routes.md), [incident-group](../domain/incident-group.md)
- **looks-like-but-is-not:** Unmasked statement inside `unmaskedMap` lives in React session state only and never persists unredacted into queue payloads.

## If you change this

- **Hits:** `Backend/lib/types/ui.ts`, [officer-routes](../api/officer-routes.md)
- **Does not hit:** Citizen intake routes

## Surfaces

| Surface | Role |
|---|---|
| Officer Mode | Reviews queue, unmasks sensitive cases, confirms incident links, dispatches assignments |

## See

- Orchestrator: [officer-console.tsx](../../../../Frontend/components/officer/officer-console.tsx)
- Detail Card: [grievance-detail-card.tsx](../../../../Frontend/components/officer/grievance-detail-card.tsx)
