---
type: reference
status: live
description: HTTP route contracts, auth requirements, and key request/response payloads.
---

# API Contract — Next.js Route Handlers

All inputs validated with `zod`. Officer routes require `x-officer-token` verified server-side.

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/intake/voice` | Public | Sarvam `saaras:v4` REST multipart STT + 50 keyterms |
| `POST` | `/api/v1/grievances` | Public | Persist-first insert (`status='Submitted'`, `ANALYSIS_PENDING`) |
| `PATCH` | `/api/v1/grievances/[id]` | Public | Citizen Step 2 edit (summary/location/missing field) |
| `POST` | `/api/v1/grievances/[id]/analyze` | Public | Full AI + Policy + RAG + Dup + SLA pipeline (`maxDuration=60`) |
| `GET` | `/api/v1/grievances/[id]` | Public | Citizen tracking (redacted if `identity_hiding=true`) |
| `GET` | `/api/v1/officer/queue` | Officer | Filtered queue (`needs_review\|sla_risk\|sensitive\|repeat\|all`) + KPI counts + taluka hotspots |
| `POST` | `/api/v1/grievances/[id]/assign` | Officer | Idempotent tx: assign dept + `action_logs` + `notification_outbox` |
| `POST` | `/api/v1/grievances/[id]/review` | Officer | Reassign dept, escalate, request info |
| `POST` | `/api/v1/grievances/[id]/unmask` | Officer | Audited reveal (`reason` required) → writes `action_logs` |
| `GET` | `/api/v1/incidents` | Officer | Incident groups + member grievances |
| `PATCH` | `/api/v1/incidents/[id]/members` | Officer | Confirm/reject incident link (`link_status`: `CONFIRMED\|REJECTED`) |
| `POST` | `/api/v1/mock-webhook/[mock_webhook_id]` | Internal | Native mock receiver (`MOCK-WEBHOOK-D001..D020`) → `webhook_deliveries` |
| `GET` | `/api/v1/webhook-deliveries` | Officer | Recent deliveries for Settings Modal |

## Key Payloads

### `POST /api/v1/grievances`
Req: `{ complaint_text: string, language?: string, broad_location_taluka?: string, broad_location_locality?: string }`
Res (`201`): `{ grievance_id: "GRV-00801", status: "Submitted", workflow_stage: "ANALYSIS_PENDING" }`

### `POST /api/v1/grievances/[id]/assign`
Headers: `x-officer-token`, `x-idempotency-key`
Req: `{ department_id: "D002", note?: string }`
Res (`200`): `{ grievance_id: "GRV-00801", department_id: "D002", workflow_stage: "HUMAN_ASSIGNED", audit_id: "uuid", webhook_status: "DELIVERED" }`

### `POST /api/v1/grievances/[id]/unmask`
Req: `{ reason: string (min 5 chars) }`
Res (`200`): `{ grievance_id: "GRV-00805", complaint_text: "...", audit_id: "uuid" }`