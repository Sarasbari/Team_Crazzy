---
type: reference
status: live
description: How NivaranOS turns a grievance into a 768-d embedding, retrieves similar cases with pgvector, and uses them safely in the AI pipeline.
---

# RAG Pipeline — Similar Case Retrieval in NivaranOS

RAG (Retrieval-Augmented Generation) in NivaranOS means:

1. Turn the current grievance into a **768-dimensional embedding** (a numeric fingerprint of its meaning).
2. Search **past grievances** in Supabase Postgres using **pgvector** cosine similarity.
3. Bring back the **Top-5 similar cases** as evidence.
4. Use those cases to inform the AI narration, officer UI, and a possible **historical intervention proposal** — never to auto-close a case.

## 1. High-level RAG flowchart

```mermaid
flowchart TD
  subgraph IN["Inputs"]
    G["Current grievance<br/>complaint text, category,<br/>subcategory, locality, taluka"]
  end

  subgraph EMB["Embedding step"]
    B["Build embedding input<br/>(category | subcategory | locality | taluka |<br/>summary/complaint only if not protected)"]
    GE["Google Gemini<br/>gemini-embedding-001<br/>outputDimensionality = 768"]
  end

  subgraph DB["Supabase Postgres + pgvector"]
    T["grievances.embedding<br/>vector(768) + HNSW cosine index"]
    RPC["SQL RPC<br/>match_similar_grievances(...)"]
  end

  subgraph POST["Post-retrieval processing"]
    F["Filter protected rows<br/>sensitive / identity_hiding excluded"]
    P["Load synthetic precedents only<br/>resolution_text for SYNTHETIC_DEMO<br/>Resolved / Closed cases"]
    S["Map results<br/>clamp similarity 0..1, top 5"]
  end

  subgraph OUT["Outputs"]
    EV["decision_evidence.retrieval<br/>(stored on grievance)"]
    C2["Call 2 grounded narration<br/>precedent IDs + intervention text"]
    PR["Proposal to officer<br/>only if eligible, same category,<br/>resolution exists, similarity >= 0.65"]
    API["GET /api/v1/grievances/[id]/similar"]
  end

  G --> B --> GE -->|"768-d vector"| RPC
  T --> RPC
  RPC --> F --> P --> S
  S --> EV
  S --> C2
  S --> PR
  S --> API
```

## 2. Sequence inside the analysis pipeline

```mermaid
sequenceDiagram
  autonumber
  participant P as analyzeGrievancePipeline()
  participant T as withTracedSpan()
  participant GE as embedText768()
  participant G as Gemini API
  participant R as retrieveSimilarCases()
  participant DB as Supabase Postgres
  participant POL as evaluateDeterministicPolicy()
  participant C2 as runGeminiCall2 / fallback
  participant FIN as finish_analysis RPC

  P->>P: build embeddingInput from category, subcategory,<br/>locality, taluka, summary/complaint (if allowed)
  P->>T: span "gemini.embedding_768d"
  T->>GE: embedText768(embeddingInput)
  GE->>G: embedContent(model=gemini-embedding-001,<br/>outputDimensionality=768, timeout 15s)
  G-->>GE: 768-dim vector
  GE-->>P: embeddingVector

  P->>T: span "tool.pgvector_rag" (parallel with<br/>duplicate_engine and sla_risk)
  T->>R: retrieveSimilarCases({embedding, excludeGrievanceId, matchCount: 5})
  R->>DB: rpc match_similar_grievances(query_embedding, 5,<br/>exclude_grievance_id, null, include_sensitive=false)
  DB-->>R: rows ordered by cosine distance, limit <= 25
  R->>R: re-filter sensitive / identity_hiding
  R->>DB: fetch resolution_text only for SYNTHETIC_DEMO<br/>Resolved/Closed matches
  R-->>P: SimilarCaseResult[] with similarity
  P->>P: reportedImpact() + evaluateDeterministicPolicy(final)
  P->>C2: precedents (same category, non-protected,<br/>with resolution text) + similar case IDs
  P->>FIN: persist embedding, embedding_model,<br/>decision_evidence.retrieval, proposal, trace_id
```

## 3. Step-by-step explanation

### Step 1 — Build the embedding input

In `src/lib/orchestrator/analyze.ts`, after Gemini Call 1 extracts category/language/location and the deterministic policy computes `initialPolicy`, the pipeline builds:

```ts
const embeddingInput = [
  initialPolicy.category,
  initialPolicy.subcategory,
  normalizedLocality,
  normalizedTaluka,
  initialPolicy.identity_hiding ? "" : call1Output.summary_en,
  initialPolicy.identity_hiding ? "" : grievance.complaint_text,
]
  .filter((v): v is string => Boolean(v && v.trim().length > 0))
  .join(" | ");
```

Why this order?

- **Category + subcategory** anchor the semantic topic.
- **Locality + taluka** anchor the geographic context.
- **Summary + complaint text** add the citizen's own words — **only when the case is not identity-hiding**.
- `" | "` keeps sections visible to the embedding model.

### Step 2 — Generate a 768-d embedding

`embedText768()` in `src/lib/ai/gemini.ts`:

- Uses `GEMINI_API_KEY` and Google GenAI (`v1beta`).
- Calls `ai.models.embedContent()` with:
  - `model: "gemini-embedding-001"` (`AI_MODELS.EMBEDDING`)
  - `outputDimensionality: 768` (`AI_MODELS.EMBEDDING_DIMS`)
  - `AbortSignal.timeout(15_000)`
- Validates that exactly 768 finite values come back; otherwise throws `GeminiAnalysisError("EMBEDDING_FAILED", ...)`.
- Wrapped in `metered("embed", 1, ...)` for provider usage tracking.
- Traced with span **`gemini.embedding_768d`**.

### Step 3 — Query pgvector via Supabase RPC

`retrieveSimilarCases()` in `src/lib/engines/rag.ts`:

```ts
const vectorLiteral = `[${params.embedding.join(",")}]`;

const { data, error } = await supabase.rpc("match_similar_grievances", {
  query_embedding: vectorLiteral,
  match_count: params.matchCount ?? 5,
  exclude_grievance_id: params.excludeGrievanceId,
  filter_taluka: params.filterTaluka ?? null,
  include_sensitive: false,
});
```

The SQL function `match_similar_grievances` (defined in `supabase/migrations/202612150002_rpc_and_functions.sql`):

- Uses **pgvector cosine distance** operator `<=>`.
- Computes `similarity = (1 - (embedding <=> query_embedding))::double precision`.
- Filters:
  - `embedding IS NOT NULL`
  - `grievance_id != exclude_grievance_id` (never returns the current case)
  - `include_sensitive = TRUE OR (sensitive = FALSE AND identity_hiding = FALSE)` — public RAG excludes both sensitive and identity-hiding rows
  - optional `filter_taluka`
- Orders by smallest cosine distance (most similar first).
- Limits to `GREATEST(1, LEAST(match_count, 25))`, so the API cannot ask for more than 25 results and always gets at least 1.
- Redacts `complaint_text` for identity-hiding rows as `[IDENTITY PROTECTED — REDACTED]` as a defense-in-depth measure.

The application code then filters again in JS:

```ts
const matches = ((data ?? []) as MatchSimilarRpcRow[])
  .filter(row => !row.sensitive && !row.identity_hiding);
```

### Step 4 — Load historical intervention text only from synthetic precedents

Still in `retrieveSimilarCases()`:

- Only matches that are both:
  - `data_origin === "SYNTHETIC_DEMO"`
  - `status` is `Resolved` or `Closed`

  are used to fetch `resolution_text` from `grievances`.

- The fetched text is capped at **350 characters** and attached as `resolution` on the result.
- Live case `resolution_text` is never fed into the model context.

Each result is normalized to `SimilarCaseResult`:

```ts
{
  grievance_id,
  data_origin,
  status,
  similarity,        // clamped to 0..1, rounded to 3 decimals
  category_id,
  normalized_taluka,
  normalized_locality,
  submission_date,
  summary_en,
  resolution?,       // only synthetic resolved/closed precedents
}
```

## 4. Retrieval uses — what happens with the Top-5?

| Use | Where | Rule |
| --- | --- | --- |
| Stored evidence | `decision_evidence.retrieval` in `finish_analysis` | Stored as `[{id, similarity}]`; **empty** when `identity_hiding` |
| Returned to officer API | `AnalyzeGrievanceResponse.similar_cases` | Public route response strips similar cases when protected; stored evidence is visible to authorised officers |
| Call 2 narration context | `call2Params.precedents` and `similarCaseIds` | Only non-protected cases; precedents must match final category and have `resolution` |
| Proposal | `decision_evidence.proposal` | Only when `resolution_eligible` **and** not `identity_hiding`, same category, has resolution, and `similarity >= 0.65` |
| Officer UI | `decision_evidence.retrieval`, `.proposal`, `.precedents` | Shows retrieval list, "verify this past intervention" prompt, synthetic precedents archive |
| Standalone endpoint | `GET /api/v1/grievances/[id]/similar` | Officer-auth read endpoint; reuses the case's stored embedding to return Top-5 |

### Proposal rule in code

```ts
const reference = finalPolicy.resolution_eligible && !finalPolicy.identity_hiding
  ? similarCases.find(
      c => c.category_id === finalPolicy.category_id &&
           c.resolution &&
           c.similarity >= 0.65
    )
  : undefined;

const proposal = reference
  ? {
      id: reference.grievance_id,
      similarity: reference.similarity,
      intervention: reference.resolution,
      department: finalPolicy.department_id,
      requires_verification: true,
    }
  : null;
```

A proposal is **advisory only**: it requires human verification and never triggers auto-closure.

## 5. Similarity score and thresholds

- **Metric:** cosine similarity on 768-dimensional embeddings, range 0..1 (after clamping).
- **RAG retrieval:** returns the Top-5 nearest neighbours **with no minimum similarity cutoff** in the SQL function itself.
- **Proposal threshold:** `similarity >= 0.65` plus eligibility/category/resolution checks.
- Duplicate detection is a **separate engine** (`src/lib/engines/duplicates.ts`) with its own score formula `D = 0.60S + 0.25G + 0.15T`; do not confuse the two.

## 6. Privacy and safety rules

| Protection | Behavior |
| --- | --- |
| Sensitive / identity-hiding cases as sources | Excluded from public RAG by SQL (`include_sensitive = false` checks both flags) and filtered again in JS |
| Sensitive / identity-hiding case as query | Its embedding input omits `summary_en` and `complaint_text`; only category/subcategory/locality/taluka are embedded |
| Model context | Similar case summaries/resolution text are wrapped with `wrapUntrustedComplaint()` before entering Call 2 prompt |
| Protected case storage | `decision_evidence.retrieval` is stored as `[]`; `precedents` and `similarCaseIds` are empty; `proposal` is null |
| Prompt injection | Pre-screen runs before analysis; `VECTOR_ENGINE_DEGRADED` logs failures; vectors unavailable sets policy rule `NO_VECTORS` and forces officer review |
| Live precedent text | Only `SYNTHETIC_DEMO` resolved/closed cases contribute `resolution_text` |
| Trace output | `tool.pgvector_rag` span logs match IDs/similarities only; when identity-hiding the logged matches are `[]` |

## 7. Failure and degradation behavior

If the embedding call or any of the parallel vector tools (`retrieveSimilarCases`, `evaluateAndLinkDuplicates`, `computeDepartmentSlaRisk`) throws:

1. The pipeline catches the error.
2. It writes an `action_logs` row with action `VECTOR_ENGINE_DEGRADED`.
3. `vectorsAvailable` stays `false`.
4. `similarCases` stays `[]`, `proposal` becomes `null`.
5. Final deterministic policy receives `vectorUnavailable: true`, adds rule `NO_VECTORS`, and forces `REVIEW_PENDING` / officer confirmation.

So RAG failure never blocks saving a grievance; it downgrades the case to manual review.

## 8. Embedding lifecycle

| Event | What happens |
| --- | --- |
| New grievance analyzed | Pipeline generates embedding and `finish_analysis` persists `embedding` + `embedding_model` (`gemini-embedding-001`) and writes `decision_evidence` |
| Citizen edits complaint text or location | `PATCH /api/v1/grievances/[id]` clears `embedding`, `embedding_model`, `decision_evidence`, `trace_id`, classification fields and resets stage to `ANALYSIS_PENDING`. Next `/analyze` re-embeds |
| Seed/backfill | `scripts/seed-embeddings.ts` embeds synthetic non-protected rows with `buildEmbeddingInput()` and stores 768-d vectors. `scripts/full-history.ts` / `scripts/paper-history.ts` support local history embedding |
| Erasure request | `POST /api/v1/citizen/erasure` deletes `grievance_embeddings` rows and, for completed erasures with no holds, nulls `grievances.embedding`; pending jobs are cancelled |
| Archived/erased rows | Excluded from RAG once embedding is null or flags mark them protected |

## 9. Current implementation vs v2 schema

The active code path in `src/lib/engines/rag.ts` and `src/lib/orchestrator/analyze.ts` uses:

- **Legacy column:** `grievances.embedding vector(768)` + HNSW cosine index `idx_grievances_embedding`
- **Legacy RPC:** `match_similar_grievances(...)`, shown in this document.

The database also contains a newer scale-oriented structure from `supabase/migrations/202612230003_scale_media_and_analysis.sql`:

- Table `grievance_embeddings (grievance_id, embedding halfvec(768), is_public_rag, model)`
- Partial HNSW index `idx_grv_emb_public_hnsw` for `is_public_rag = TRUE`
- RPC `match_similar_grievances_v2(query_embedding halfvec(768), match_count, exclude_grievance_id, filter_taluka)`

At the time of writing, the v2 table/RPC is present and tested in `tests/integration/scale-v2.test.ts` but is **not yet wired into the live `retrieveSimilarCases()` path**. Until the dual-read/write migration lands, `grievances.embedding` + `match_similar_grievances` is the production RAG path.

## 10. Standalone endpoint: `GET /api/v1/grievances/[id]/similar`

File: `src/app/api/v1/grievances/[id]/similar/route.ts`

Flow:

1. Requires officer auth via `requireOfficerAuth(request)`.
2. Validates `GRV-\d{5,}` format.
3. Loads `grievance_id, embedding, sensitive` from `grievances`.
4. If `sensitive`, returns `excluded_from_public_rag: true, similar_cases: []`.
5. Parses the stored embedding string/array into 768 finite numbers.
6. If missing/invalid, returns empty `similar_cases`.
7. Calls `retrieveSimilarCases({ embedding, excludeGrievanceId, matchCount: 5 })`.
8. Returns Top-5 similar cases.

> Note: this endpoint checks `sensitive` for the `excluded_from_public_rag` flag; the SQL retrieval still excludes candidates that are `sensitive` or `identity_hiding`.

## 11. Observability mapping

| Span | Source | Notes |
| --- | --- | --- |
| `gemini.embedding_768d` | `withTracedSpan` around `embedText768` | `observationType: "span"` |
| `tool.pgvector_rag` | `withTracedSpan` around `retrieveSimilarCases` | `observationType: "tool"`, attributes `include_sensitive: false`, `top_k: 5`; output logs match IDs + similarities only (empty when identity hiding) |
| `policy.master_gate` | Later deterministic policy uses RAG-driven flags | Records rules such as `NO_VECTORS`, retrieval evidence IDs in output |
| `tool.duplicate_engine` | Separate parallel engine | Uses the same embedding for duplicate candidates, but output is duplicate candidates/recurrence, not RAG matches |

Spans are scope `langfuse-sdk`: exported to Langfuse Cloud and to OTLP/Tempo/Grafana via the shared `NodeSDK`. Because RAG runs inside `nivaran.grievance.analyze`, the whole request shares one `trace_id`.

## 12. Key files

| File | Role |
| --- | --- |
| `src/lib/engines/rag.ts` | `retrieveSimilarCases()`, synthetic precedent loading, similarity normalization |
| `src/lib/ai/gemini.ts` | `embedText768()` with model/dimension validation and timeout |
| `src/lib/orchestrator/analyze.ts` | Builds embedding input, orchestrates RAG/duplicates/SLA, proposal and evidence persistence |
| `src/app/api/v1/grievances/[id]/similar/route.ts` | Officer-only Top-5 endpoint |
| `src/lib/engines/duplicates.ts` | Separate duplicate/incident scoring using the same embedding |
| `src/lib/engines/policy.ts` | Deterministic policy gate consuming `vectorUnavailable`, duplicate and RAG-derived evidence |
| `supabase/migrations/202612150001_init_nivaran_schema.sql` | `grievances.embedding vector(768)` + HNSW cosine index |
| `supabase/migrations/202612150002_rpc_and_functions.sql` | `match_similar_grievances` RPC |
| `supabase/migrations/202612230003_scale_media_and_analysis.sql` | v2 `grievance_embeddings` halfvec table/RPC (not yet wired into runtime) |
| `scripts/seed-embeddings.ts` | Synthetic seed embedding backfill |
| `scripts/full-history.ts`, `scripts/paper-history.ts` | Local history and paper precedent embedding helpers |
| `src/app/api/v1/citizen/erasure/route.ts` | Deletes embeddings on erasure |
| `src/app/api/v1/grievances/[id]/route.ts` | Clears embedding on citizen edit |
