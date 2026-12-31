---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Backend/lib/auth/officer.ts
description: Officer-authenticated session, queue, assign, review, unmask, similar, and incident endpoints.
---

# Officer Routes

The [cleanup handlers](../../../../Frontend/app/api/v1/officer/cleanup/%5B...path%5D/route.ts) use the same officer gate and an explicit synthetic demo scope. Read [the command contracts](../../../../../02_Documentation/reference/api_contract.md) before changing review actions or delivery.

Server-token guarded routes (`x-officer-token` header or HttpOnly `nivaran_officer_token` cookie verified via `requireOfficerAuth`).

## Why this shape

- Service-role Supabase client bypasses RLS, so every officer read/mutation endpoint must enforce `requireOfficerAuth` explicitly at the route boundary.

## Shape

- `GET/POST/DELETE /api/v1/officer/session`: Timing-safe `OFFICER_DEMO_TOKEN` check issuing HttpOnly cookie (rate-limited).
- `GET /api/v1/officer/queue`: Thin handler delegating to `getOfficerQueue` with offset pagination (`offset`, `limit`, `has_more`).
- `POST /api/v1/grievances/[id]/assign`: Idempotent `assign_grievance_tx` RPC + outbox dispatch.
- `POST /api/v1/grievances/[id]/review`: Reassign via `assign_grievance_tx` or `review_case` RPC for escalate, request info, in-progress, or human resolve/close.
- `POST /api/v1/grievances/[id]/unmask`: Audited `reveal_identity` RPC (`reason` required, `Cache-Control: no-store`, never logs complaint text to Langfuse).
- `GET /api/v1/grievances/[id]/similar`, `GET /api/v1/incidents`, `PATCH /api/v1/incidents/[id]/members`.

Citations: `Backend/lib/auth/officer.ts:40`, `Frontend/app/api/v1/officer/queue/route.ts:7`, `Frontend/app/api/v1/grievances/[id]/assign/route.ts:14`, `Frontend/app/api/v1/grievances/[id]/review/route.ts:10`, `Frontend/app/api/v1/grievances/[id]/unmask/route.ts:8`.

## Connected to

- **owns:** `Backend/lib/services/officer-queue.ts`
- **joins:** [grievance](../domain/grievance.md), [audit-outbox](../domain/audit-outbox.md), [incident-group](../domain/incident-group.md), [officer-console](../ui/officer-console.md)
- **looks-like-but-is-not:** Queue returns redacted placeholder for `identity_hiding=true`; only `POST /unmask` returns raw `complaint_text`.

## If you change this

- **Hits:** [officer-console](../ui/officer-console.md), `Backend/lib/schemas/officer.ts`, `Other_Files/tests/smoke-m2.test.ts`, `Other_Files/tests/verify-m4.test.ts`, `Other_Files/tests/hardening.test.ts`
- **Does not hit:** Citizen Step 1–3 intake

## Surfaces

| Surface | Role |
|---|---|
| Officer Console | Authenticates session, loads queue/RAG, executes mutations |
| Settings Modal | Shares HttpOnly session cookie for `seed-status` & `webhook-deliveries` |

## See

- Auth: [officer.ts](../../../../Backend/lib/auth/officer.ts)
- Queue Service: [officer-queue.ts](../../../../Backend/lib/services/officer-queue.ts)
- Assign: [route.ts](../../../../Frontend/app/api/v1/grievances/%5Bid%5D/assign/route.ts)
