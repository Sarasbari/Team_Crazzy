---
type: reference
status: live
description: Safety screen, Gemini Call 1 & 2 contracts, RAG, duplicate formula, SLA engine, and Sarvam keyterms.
---

# AI Agent Specification — Prompts, RAG, Duplicates & SLA

## 1. Stage 1 — Pre-LLM Safety Screen (Deterministic)
- Normalize Unicode/whitespace.
- Match multilingual regex/keywords: harassment, assault, child abuse/safety, threat, live/exposed wire, suicide/self-harm (EN/MR/HI).
- Match sets `pre_screen_sensitive=true` → forces `sensitive=true`, `identity_hiding=true`, `REVIEW_PENDING`.
- Escape user delimiters; pass complaint inside `<untrusted_complaint>` JSON field.

## 2. Gemini Call 1 — Extract & Triage
- **Model:** `gemini-3.5-flash-lite` (fallback: `gemini-3.8-flash`).
- **Prompt:** Include full 30-row `category_id + category + subcategory` table.
- **Strict Zod Output:**
```json
{
  "summary_en": "string",
  "language": "mr-IN | hi-IN | en-IN | unknown",
  "category_id": "C001..C030 | UNCLASSIFIED",
  "locality_extracted": "string | null",
  "taluka_extracted": "string | null",
  "urgency_candidate": "LOW | MEDIUM | HIGH | CRITICAL",
  "missing_fields": ["string"],
  "sensitive_signals": ["string"],
  "confidence": 0.0
}
```
- Retry once on schema error; on second failure → `workflow_stage='FAILED_ANALYSIS'`.

## 3. Deterministic Policy & RAG
- Lookup exact `category_id` in `category_master` → derive `responsible_department_id`, `sla_days`, `sensitive`, `identity_hiding`, `default_priority`.
- Embed `summary_en + complaint_text + locality` via `gemini-embedding-001` (`outputDimensionality: 768`).
- pgvector Top-5 cosine search (`WHERE sensitive = FALSE` for public RAG). Return `grievance_id`, `data_origin`, `status`, `similarity`.

## 4. Duplicate & Incident Scoring (Zero Coordinates)
$$D = 0.60S + 0.25G + 0.15T$$
- $S$: cosine similarity (`0..1`).
- $G$: `1.0` same normalized locality (`Wazirabad`→`Vazirabad`), `0.5` same taluka, `0.0` different taluka. Omit & renormalize if location missing.
- $T$: linear decay over `14d` active incident window (separate `90d` recurrence counter).
- Bands: `<0.70` none; `0.70–0.84` candidate; `>=0.85` high-confidence candidate. Always link in `incident_members`; **never delete/merge**.

## 5. Explainable SLA Risk Engine
- Query dept open backlog (`Submitted` + `In Progress`), historical resolved count $n$, p75 resolution days, breach rate.
- If $n < 10$ → `LIMITED_HISTORY` (e.g. `D019` has `n=7`).
- Else `HIGH` if `sla_days < dept_p75` or backlog elevated; `MEDIUM` if `sla_days < dept_median`; else `LOW`.
- Output grounded reasons with exact denominators (`71.7% (43/60)`). Never output fake probabilities.

## 6. Gemini Call 2 — Grounded Rationale & Ack
- Inputs: verified backend policy, RAG IDs, SLA reasons, `workflow_stage`.
- Outputs: `{ officer_rationale: string, citizen_ack: string (in detected language) }`.
- Never claim resolved/assigned unless DB tx committed.

## 7. Sarvam `saaras:v4` Keyterms (50 Exact)
- 16 talukas: `Nanded`, `Ardhapur`, `Mudkhed`, `Bhokar`, `Biloli`, `Degloor`, `Kandhar`, `Loha`, `Naigaon`, `Hadgaon`, `Kinwat`, `Mahur`, `Dharmabad`, `Umri`, `Himayatnagar`, `Mukhed`.
- 6 Nanded HQ localities: `Vazirabad`, `Wazirabad`, `CIDCO`, `Shivaji Nagar`, `Taroda`, `Itwara`.
- Top 28 remaining localities by CSV frequency (generated programmatically).