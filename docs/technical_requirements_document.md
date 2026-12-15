---
type: reference
status: live
description: Runtime stack versions, latency SLOs, reliability patterns, and security rules.
---

# Technical Requirements Document (TRD)

## 1. Stack & Versions
- **Framework:** Next.js 16.5.1 (App Router), React 19, TypeScript 7 (`@typescript/native` + `@typescript/typescript6` for ESLint)
- **Styling/Motion:** Tailwind CSS v4, shadcn/ui, `motion/react`
- **Validation:** `zod`
- **Database:** Supabase PostgreSQL + `pgvector` (HNSW, `vector_cosine_ops`, `768` dims)
- **LLM:** `@google/genai` — `gemini-3.5-flash-lite` (primary), `gemini-3.8-flash` (fallback), `gemini-embedding-001` (`768` dims)
- **STT:** Sarvam `saaras:v4` REST `POST https://api.sarvam.ai/speech-to-text` (`multipart/form-data`, `<=30s` audio)
- **Observability:** Langfuse JS/TS SDK + `@opentelemetry/sdk-node` (`LangfuseSpanProcessor`)
- **Hosting:** Vercel

## 2. Performance & Runtime
- `POST /api/v1/grievances`: p95 `< 2s` (DB insert only).
- `POST /api/v1/grievances/[id]/analyze`: p95 target `<= 10s`; `export const maxDuration = 60;` explicitly set.
- Vercel Fluid Compute: Hobby `300s` default when enabled (`10s` default / `60s` max if disabled). Never rely on defaults.
- UI feedback: `< 400ms` (Doherty threshold) via optimistic skeletons and `whileTap`.

## 3. Reliability & Observability
- **Persist-First:** Complaint committed before AI starts.
- **Idempotency:** Unique `idempotency_key` on all mutating actions (`assign`, `review`, `unmask`).
- **Outbox Pattern:** Assignment + `action_logs` + `notification_outbox` in single Postgres transaction. Webhook delivery async post-commit with bounded exponential backoff (max 3 retries).
- **Langfuse Flush:** Call `after(async () => { await langfuseSpanProcessor.forceFlush(); })` in Route Handlers. Never drop spans on serverless freeze.

## 4. Security & Privacy
- Officer mutations require `x-officer-token` (or HttpOnly demo session cookie) verified against `process.env.OFFICER_DEMO_TOKEN`.
- Never ship `SUPABASE_SERVICE_ROLE_KEY` to client.
- Redact PII before Langfuse spans, logs, and webhooks when `identity_hiding=true`.
- Note: Service-role key bypasses Supabase RLS; enforce explicit authorization checks in every Route Handler.