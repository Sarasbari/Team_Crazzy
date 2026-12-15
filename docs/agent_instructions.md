---
type: reference
status: live
description: Non-negotiable backend and UI/UX engineering rules for NivaranOS.
---

# Agent Instructions — Engineering Rules

Follow strictly when generating/editing NivaranOS code.

## Non-Negotiable Backend Rules
1. **Persist-First:** `POST /api/v1/grievances` MUST commit to Postgres and return `grievance_id` before any AI/embedding/webhook call.
2. **Nullable FKs + Sequence:** `grievances.category_id` and `grievances.department_id` MUST be `NULLABLE`. Never write `'UNCLASSIFIED'` into `category_id`; write `'UNCLASSIFIED'` into `workflow_stage`. Use `grievance_id_seq START 801`.
3. **Exact Enums:**
   - `status`: `'Submitted' | 'In Progress' | 'Resolved' | 'Closed'` ONLY.
   - `workflow_stage`: `'ANALYSIS_PENDING' | 'ANALYZING' | 'REVIEW_PENDING' | 'UNCLASSIFIED' | 'AUTO_ASSIGNED' | 'HUMAN_ASSIGNED' | 'FAILED_ANALYSIS' | 'DUPLICATE_CHECK_PENDING' | 'ACTION_PENDING'`.
4. **Max 2 Gemini Calls:** Call 1 = structured extract/triage (`Zod` validated); Call 2 = grounded officer rationale + native citizen ack. Never add sequential extra LLM calls.
5. **Model IDs:** Primary `gemini-3.5-flash-lite`; Fallback `gemini-3.8-flash`; Embeddings `gemini-embedding-001` (`outputDimensionality: 768`).
6. **Pre-LLM Safety Gate:** Run deterministic multilingual regex/keyword screen BEFORE Gemini. Fail-closed: can raise `sensitive=true` & `identity_hiding=true`, never downgrade Category Master.
7. **Zero Coordinates:** Do NOT add `latitude`/`longitude`, Haversine, PostGIS, or Leaflet. Use hierarchical locality score (`1.0` normalized locality, `0.5` taluka, `0.0` different).
8. **Saaras V4 Keyterms:** Use direct server-side REST `multipart/form-data` (do NOT assume JS SDK forwards `keyterms`). Pass 50 terms: 16 talukas + 6 Nanded HQ (`Vazirabad`, `Wazirabad`, `CIDCO`, `Shivaji Nagar`, `Taroda`, `Itwara`) + top 28 localities.
9. **Langfuse Serverless Flush:** Use Next.js `after(async () => { await langfuseSpanProcessor.forceFlush(); })` from `"next/server"`. Do NOT use `langfuse.flushAsync()`. Redact PII before trace creation.
10. **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY` or `OFFICER_DEMO_TOKEN` to browser. Validate officer token server-side on all officer mutations.

## Non-Negotiable UI/UX Rules
- **1 SPA, 2 Modes:** `Citizen | Officer` pill toggle top-center. Zero sidebar. Zero multi-page routing for core flows.
- **Theme:** Warm Civic India OKLCH tokens (`#FAF9F6` canvas, `#141E30` navy, `#C8430D` terracotta voice). Zero dead `#808080` grays.
- **Typography:** `font-mono [font-variant-numeric:slashed-zero_tabular-nums]` on all IDs/codes/metrics. No `font-light` (`<=300`) at `<=14px`.
- **Accessibility & Layout:** `min-h-svh`, `overflow-x-clip`, `whitespace-nowrap` on buttons/pills, `min-h-11 min-w-11` touch targets, visible `focus-visible:ring-2`.
- **Honesty:** Never display uncalibrated AI confidence percentages (e.g., `98%`) or fake SLA breach probabilities. Show denominators (`43/60`).
- **Motion (`RESTRAINED_SAAS`):** Wrap root in `<MotionConfig reducedMotion="user">`. Spring `{ stiffness: 450, damping: 34, mass: 0.8 }`. Animate GPU props only (`transform`, `opacity`, `clip-path`, `filter`).