---
type: reference
status: live
description: HTTP route contracts, auth requirements, and key request/response payloads.
---

# API Contract — Next.js Route Handlers

All inputs validated with `zod`. Officer routes verify `x-officer-token` or an HttpOnly officer session server-side.

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/intake/voice` | Public | Sarvam `saaras:v4` REST multipart STT + 50 keyterms |
| `POST` | `/api/v1/grievances` | Public | Persist-first insert (`status='Submitted'`, `ANALYSIS_PENDING`) |
| `PATCH` | `/api/v1/grievances/[id]` | Private receipt | Citizen Step 2 edit (summary/location/missing field) |
| `POST` | `/api/v1/grievances/[id]/analyze` | Private receipt or officer | Full AI + Policy + RAG + Dup + SLA pipeline (`maxDuration=60`) |
| `GET` | `/api/v1/grievances/[id]` | Public | Public status only. Private fields require a matching receipt and a cleared privacy screen. |
| `GET` | `/api/v1/officer/queue` | Officer | Filtered queue (`needs_review\|sla_risk\|sensitive\|repeat\|all`) + KPI counts + taluka hotspots |
| `POST` | `/api/v1/grievances/[id]/assign` | Officer | Idempotent tx: assign dept + `action_logs` + `notification_outbox` |
| `POST` | `/api/v1/grievances/[id]/review` | Officer | Reassign dept, escalate, request info |
| `POST` | `/api/v1/grievances/[id]/unmask` | Officer | Audited reveal (`reason` required) → writes `action_logs` |
| `GET` | `/api/v1/incidents` | Officer | Incident groups + member grievances |
| `PATCH` | `/api/v1/incidents/[id]/members` | Officer | Confirm/reject incident link (`link_status`: `CONFIRMED\|REJECTED`) |
| `POST` | `/api/v1/mock-webhook/[mock_webhook_id]` | Internal | Native mock receiver (`MOCK-WEBHOOK-D001..D020`) → `webhook_deliveries` |
| `GET` | `/api/v1/webhook-deliveries` | Officer | Recent deliveries for Settings Modal |
| `GET` | `/api/v1/system/health` | Public | DB readiness probe (`200` ok / `503` degraded) |
| `GET` | `/api/v1/system/maintenance` | Cron secret | Reap stuck `ANALYZING` rows + deliver due outbox retries (cron-friendly) |
| `POST` | `/api/v1/system/maintenance` | Officer | Same maintenance run with tuning knobs |

## Key Payloads

### `POST /api/v1/grievances`
Req: `{ complaint_text: string, language?: string, broad_location_taluka?: string, broad_location_locality?: string }`
Clients should generate 32 random bytes as 64 lowercase hex characters and send them as `x-receipt-token` on creation, edits and analysis. The server generates a token if omitted and returns `receipt_token` on first save. Only its hash is stored. Use the same token on retries. A key alone cannot recover it. Older receipts remain status-only. Never put tokens in URLs or logs.

Optional header: `Idempotency-Key` (8–128 chars). A replay returns `200` with the original `grievance_id` and `deduplicated: true`.
Res (`201`): `{ grievance_id: "GRV-00801", status: "Submitted", workflow_stage: "ANALYSIS_PENDING" }`

### `POST /api/v1/grievances/[id]/analyze`
Runs only when the row is `ANALYSIS_PENDING` or `FAILED_ANALYSIS`. Otherwise:
- `409 ANALYSIS_IN_PROGRESS` while `ANALYZING`
- `409 ANALYSIS_NOT_REQUIRED` for an already-decided stage
- `409 GRIEVANCE_FINALIZED` once `Resolved`/`Closed`
- `?retry=1` requires an authenticated officer. Only submitted live records can be claimed. An active analysis cannot be overridden.
- Internal mock delivery requires an active outbox lease in `x-outbox-lease`. The receiver reloads the committed payload.
Rate limit: 30 requests/minute/IP.

### `GET /api/v1/officer/queue`
Query: `filter`, `taluka`, `search`, `limit` (1–200), `offset` (≥0).
Res: `{ filter, offset, limit, has_more, kpis, taluka_hotspots, departments, items }`

### `PATCH /api/v1/grievances/[id]`
Content or location edits invalidate the prior decision: the row resets to
`workflow_stage='ANALYSIS_PENDING'` with `category_id`/`department_id`/`priority`/`sla_days`/
`embedding`/`trace_id` cleared, so the next `/analyze` re-derives them. `sensitive` and
`identity_hiding` are preserved (a citizen edit can never un-redact a protected case).

### `POST /api/v1/grievances/[id]/assign`
Headers: `x-officer-token`, `x-idempotency-key`
Req: `{ department_id: "D002", note?: string }`
Res (`200`): `{ grievance_id: "GRV-00801", department_id: "D002", workflow_stage: "HUMAN_ASSIGNED", audit_id: "uuid", webhook_status: "DELIVERED" }`

### `POST /api/v1/grievances/[id]/unmask`
Req: `{ reason: string (min 5 chars) }`
Res (`200`): `{ grievance_id: "GRV-00805", complaint_text: "...", audit_id: "uuid" }`