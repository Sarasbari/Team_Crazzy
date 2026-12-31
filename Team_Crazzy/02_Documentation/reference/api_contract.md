---
type: reference
status: live
description: HTTP route contracts, auth requirements, and key request/response payloads.
---

# API Contract — Next.js Route Handlers

All inputs validated with `zod`. Officer routes verify `x-officer-token` or an HttpOnly officer session server-side.

### Isolated cleanup demo

Under `/api/v1/officer/cleanup`, GET `reports/[id]` and `runs/[scope]` return the scoped rehearsal projection. POST `reports/[id]/decision`, `jobs/[id]/checks` and `jobs/[id]/corrections` require a UUID `x-idempotency-key`, reason code and current run version. The [command schemas](../../01_Source_Code/Backend/lib/services/cleanup-jobs.ts) define allowed actions. Disabled, stale enrollment and out-of-scope reads return 404. Authentication failure returns 401, revision conflict 409 and invalid transitions 422. See [rehearsal instructions](cleanup_rehearsal.md).

### Core routes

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

### Managed resolution

Training intake and managed enrollment accept optional consented `siteProof`. The browser reads photo GPS locally, resizes the image and sends a clean JPEG. The API validates and re-encodes it again. The authenticated `site_view` command checks the current role, district, assignment, stage and protected status on every read. The list omits precise coordinates, photos and address text. An officer can see up to five same-category open cases within 250 metres of a consented pin, with rounded distances. Approximate hotspot cells group two or more open, unprotected pins by 0.01 degrees. No external geocoding runs. Coordinates are citizen-supplied and must never authorize automatic closure.

Authenticated `tasks` returns scoped assignments. A `task` ADD uses the case revision. START, BLOCK, REASSIGN, SUBMIT, RETURN and APPROVE use the task ID and task revision. Each carries its own UUID request key. The primary proof cannot pass supervision while any related subtask lacks approval. Admin-only `outcomes` accepts inclusive IST submission dates, source, department and category. The `export` operation records the reason and returns dates, actions, stages, departments and event IDs. The `provision` operation issues or rotates a standard, expiring account secret. Never log the response.

`POST /api/v1/resolution` accepts strict JSON commands defined in [resolution.ts](../../01_Source_Code/Backend/lib/services/resolution.ts). The feature defaults off. Send the private receipt through `x-receipt-token` for enroll, track and respond. Named staff use login and an HttpOnly session for list, command, image, switch, policy, admin and logout. Training intake requires the isolated launcher. Case changes include a report ID, expected revision and UUID retry key. Refresh on 409 before retrying an edited command. Responses are private and uncached. See the [runbook](resolution_runbook.md).

## Managed workspace

The server calls `resolution_workspace` after migration 007. It delegates authorization and transitions to the existing resolution functions. `track` returns the service deadline and a comparison availability flag. For a private receipt, `comparison` returns only officer-approved photos in the current cycle during RESPONSE or CLOSED. Shared jobs, disputes, protected complaints and earlier cycles are excluded. Public tracking never includes these images.

A PHOTO command may include the device recording time in `capturedAt`. The server stores its own creation time and a checksum of the cleaned image. Device time is unverified. A VERIFY command can supply up to two reviewed proof IDs in `release`. Previous private uploads without a capture record stay private. Admin lists include the most recent 40 successful evidence access and release records, plus aggregate department results. The log contains no image data.

An officer `ASSIGN` command can carry `category` to correct a wrong type while the case is in ROUTING or MISROUTED. It needs a note, cannot enter or leave a protected category, and resets subcategory, priority and due date (migration 202612310003). Staff `list` rows carry `instructions`: the latest five assignment and rework notes, newest first, omitted for protected cases.

The `DISPUTED` list filter also returns `APPEAL` cases. Department and worker lists put work handed over in the last 24 hours first, after escalations. Receipt timeline entries include `action` (migration 202612310004).
