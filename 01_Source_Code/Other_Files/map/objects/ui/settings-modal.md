---
type: object
cluster: ui
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Frontend/components/settings/settings-modal.tsx
description: Gear modal with 3 single-mounted tabs (Webhook Delivery Log, CSV Import, Demo Trigger Presets).
---

# Settings Modal

System controls dialog (`settings-modal.tsx`) rendering one active panel at a time (`webhooks-tab.tsx`, `csv-sync-tab.tsx`, `presets-tab.tsx`).

## Why this shape

- `<AnimatePresence mode="wait">` ensures only the active tab mounts (`F02`), while `Webhooks` and `CSV Import` gate behind `officerAuthenticated`.

## Shape

- Tab 1 (`WebhooksTab`): fetches `GET /api/v1/webhook-deliveries?limit=25`.
- Tab 2 (`CsvSyncTab`): reads/posts `/api/v1/system/seed-status` (`20` depts, `30` cats, `800` history).
- Tab 3 (`PresetsTab`): loads synthetic demo fixtures into Citizen Step 1.

Citations: `Frontend/components/settings/settings-modal.tsx:40`, `Frontend/components/settings/webhooks-tab.tsx:18`, `Frontend/components/settings/csv-sync-tab.tsx:17`, `Frontend/components/settings/presets-tab.tsx:12`.

## Connected to

- **owned-by:** [app-shell](app-shell.md)
- **joins:** [system-routes](../api/system-routes.md), [citizen-flow](citizen-flow.md)
- **looks-like-but-is-not:** Demo presets are synthetic fixtures (`DEMO_PRESETS`) and never alter seed ground truth.

## If you change this

- **Hits:** [system-routes](../api/system-routes.md), `Backend/lib/constants/demo-presets.ts`
- **Does not hit:** Grievance analysis pipeline

## Surfaces

| Surface | Role |
|---|---|
| Gear Button | Opens inspection/demo controls |

## See

- Source: [settings-modal.tsx](../../../../Frontend/components/settings/settings-modal.tsx)
