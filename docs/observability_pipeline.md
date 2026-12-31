# Observability Pipeline — Grafana (OTLP Collector) and Langfuse

This document explains how NivaranOS emits traces, logs, and metrics from one shared OpenTelemetry SDK, how those signals reach Grafana via the OTLP collector, and how AI/action spans reach Langfuse directly.

> **Key distinction:** Langfuse is **not** routed through the OTel collector. A single `NodeSDK` owns both paths:
> - `LangfuseSpanProcessor` sends `langfuse-sdk` spans directly over HTTPS to Langfuse Cloud.
> - OTLP exporters send traces, logs, and metrics to `OTEL_EXPORTER_OTLP_ENDPOINT` (the OTel Collector), which fans out to Tempo, Loki, and Prometheus for Grafana.
>
> Both paths share the same `traceId`, so a request can be correlated between Grafana/Tempo and Langfuse.

## 1. High-level architecture flowchart

```mermaid
flowchart LR
  subgraph APP["NivaranOS Runtime"]
    A1["Next.js standalone app<br/>port 3000"]
    A2["Local gateway process<br/>scripts/portals.ts<br/>(5-portal training only)"]
    EL["Edge runtime logger<br/>otel-edge.ts<br/>(fetch-only OTLP/HTTP JSON)"]
  end

  subgraph SDK["Single OTel SDK per process<br/>langfuse.ts + otel.ts"]
    SDK1["NodeSDK<br/>service.name = nivaranos"]
    LF["LangfuseSpanProcessor"]
    BSP["BatchSpanProcessor<br/>(traces)"]
    BLP["BatchLogRecordProcessor<br/>(logs)"]
    MER["PeriodicExportingMetricReader<br/>(metrics every 5s)"]
    HTTP["createHttpRequestSpanProcessor<br/>onEnd of Next request span"]
  end

  subgraph DATA["Signal producers"]
    D1["withTracedSpan() AI/action spans<br/>scope = langfuse-sdk<br/>analyze, voice, assign, review,<br/>unmask, webhook, incidents, resolution"]
    D2["Structured logger<br/>logEvent / logRequest<br/>JSON stdout + OTel log"]
    D3["Direct metric calls<br/>HTTP counters/histograms +<br/>log-event counters"]
  end

  A1 --> SDK1
  A2 --> SDK1
  A1 --> D1
  A1 --> D2
  A1 --> D3
  A2 --> D2
  A2 --> D3
  D1 --> SDK1
  D2 --> SDK1
  D3 --> MER

  SDK1 --> LF
  SDK1 --> BSP
  SDK1 --> BLP
  SDK1 --> MER
  SDK1 --> HTTP
  HTTP --> D2
  HTTP --> D3

  LF -->|"HTTPS<br/>only scope = langfuse-sdk<br/>PII masked"| LFC["Langfuse Cloud<br/>LANGFUSE_BASEURL"]

  BSP -->|"POST /v1/traces<br/>OTLP/HTTP"| COL["OTel Collector :4318<br/>otel-collector.observability.svc<br/>.cluster.local"]
  BLP -->|"POST /v1/logs"| COL
  MER -->|"POST /v1/metrics"| COL

  EL -.->|"/v1/logs (edge)"| COL

  subgraph OBS["Observability namespace / Grafana stack"]
    TEMPO["Tempo<br/>(traces)"]
    LOKI["Loki<br/>(logs)"]
    PROM["Prometheus<br/>(metrics)"]
    GRAF["Grafana<br/>dashboards + trace/log correlation"]
  end

  COL --> TEMPO
  COL --> LOKI
  COL --> PROM
  TEMPO --> GRAF
  LOKI --> GRAF
  PROM --> GRAF
```

## 2. Request + AI analysis sequence diagram (function-level)

This is the traced path for `POST /api/v1/grievances/[id]/analyze`, the main AI triage pipeline.

```mermaid
sequenceDiagram
  autonumber
  participant U as User / Browser
  participant R as POST /api/v1/grievances/[id]/analyze<br/>route.ts
  participant RL as enforceDistributedRateLimitDecision()
  participant DB as Supabase Admin
  participant T as withTracedSpan()
  participant P as analyzeGrievancePipeline()
  participant SF as runPreLlmSafetyScreen() /<br/>wrapUntrustedComplaint()
  participant G1 as runGeminiCall1() /<br/>runGeminiCall2() / embedText768()
  participant POL as evaluateDeterministicPolicy() /<br/>reportedImpact()
  participant ENG as retrieveSimilarCases() /<br/>evaluateAndLinkDuplicates() /<br/>computeDepartmentSlaRisk()
  participant OUT as dispatchOutboxItem()
  participant SDK as NodeSDK<br/>(same process)
  participant LF as Langfuse Cloud
  participant C as OTel Collector :4318
  participant S as Tempo / Loki / Prometheus
  participant GF as Grafana

  U->>R: POST /api/v1/grievances/GRV-xxxxx/analyze
  R->>RL: rate-limit check "grievances:analyze"
  RL-->>R: allow / 429 response
  R->>SDK: scheduleLangfuseFlush() in after()
  R->>R: validate ID, detect officer, retry, async flags
  R->>DB: select grievance workflow_stage, status, updated_at, data_origin
  DB-->>R: current row
  R->>R: guard: ownsReceipt / ANALYZABLE_STAGES / not ANALYZING / not finalized
  R->>DB: update workflow_stage=ANALYZING, analysis_claim=claim
  DB-->>R: claimed row or 409 CASE_BUSY

  R->>P: analyzeGrievancePipeline({grievanceId, claim, citizenCategory, requestOrigin, simulation})
  P->>DB: load grievance + category_master + departments
  P->>SF: runPreLlmSafetyScreen(complaint + location)
  SF-->>P: pre_screen_sensitive, signals, prompt_injection_detected
  alt prompt injection detected
    P->>DB: insert action_logs PROMPT_INJECTION_BLOCKED
  end

  P->>T: withTracedSpan("nivaran.grievance.analyze", observationType="chain")
  Note over T: creates root span scope langfuse-sdk<br/>traceId = rootSpan.spanContext().traceId
  T->>SDK: root span starts (spanContext traceId available)
  alt params.simulation
    P->>DB: insert action_logs DEMO_*
  end

  Note over P,G1: Stage 2 — Gemini Call 1 extraction + triage
  P->>T: withTracedSpan("gemini.call_1.extract_triage", observationType="generation")
  T->>G1: runGeminiCall1({normalizedText, categories, talukaHint, localityHint})
  G1->>G1: getGenAiClient() -> wrapUntrustedComplaint() -> generateContent with JSON schema
  G1-->>P: { output, modelUsed, attempts }
  P->>T: set model.name + langfuse.observation.output
  Note over P: on GeminiAnalysisError: mark FAILED_ANALYSIS,<br/>log AI_ANALYSIS_FAILED, return fallback response

  Note over P,POL: Stage 3 — deterministic master lookup + location normalization
  P->>P: normalizeLocality() / normalizeTaluka() / inferTalukaFromLocality()
  P->>POL: evaluateDeterministicPolicy(initial inputs)
  POL-->>P: initialPolicy (category, dept, SLA, sensitivity, workflow stage)
  Note over P: Note: Stage 5 recalculates finalPolicy with vectors/duplicates/impact

  Note over P,ENG: Stage 4 — embedding + vector engines
  P->>T: withTracedSpan("gemini.embedding_768d")
  T->>G1: embedText768(embeddingInput)
  G1-->>P: 768-dim vector or error
  par parallel vector tools
    P->>T: withTracedSpan("tool.pgvector_rag", observationType="tool")
    T->>ENG: retrieveSimilarCases({embedding, excludeGrievanceId, matchCount: 5})
    ENG->>DB: rpc match_similar_grievances(include_sensitive=false)
    ENG-->>P: similarCases[]
  and
    P->>T: withTracedSpan("tool.duplicate_engine", observationType="tool")
    T->>ENG: evaluateAndLinkDuplicates({grievanceId, categoryId, embedding, ...})
    ENG->>DB: rpc find_recent_category_candidates + count_recurrences
    ENG->>DB: create/link incident_groups when candidates found
    ENG-->>P: duplicateResult{{candidates, recurrence_90d_count, incident_id}}
  and
    P->>T: withTracedSpan("tool.sla_risk", observationType="tool")
    T->>ENG: computeDepartmentSlaRisk(departmentId, slaDays)
    ENG->>DB: rpc compute_department_sla_stats
    ENG-->>P: slaAssessment
  end
  Note over P: if vector block fails, insert VECTOR_ENGINE_DEGRADED<br/>and continue with vectorsAvailable=false

  Note over P,POL: Stage 5 — final deterministic gate
  P->>POL: reportedImpact(complaint_text)
  POL-->>P: { count, unit, source } or null
  P->>T: withTracedSpan("policy.master_gate", observationType="tool")
  T->>POL: evaluateDeterministicPolicy({initial + impact + recurrence + duplicate + vectorUnavailable})
  POL-->>P: finalPolicy (workflow_stage, priority, rule_ids, resolution_eligible)
  P->>T: set langfuse.observation.output (category, stage, rules, evidence)

  Note over P,G1: Stage 6 — grounded narration (may run in parallel with persist)
  alt extractionAttempts >= 2 or identity_hiding or prompt_injection or time budget exceeded
    P->>P: buildDeterministicCall2Fallback(call2Params)
  else normal Gemini Call 2
    P->>T: withTracedSpan("gemini.call_2.grounded_narrate", observationType="generation")
    T->>G1: runGeminiCall2(call2Params)
    G1->>G1: metered + withTimeout + zod parse + checkNarration()
    G1-->>P: { output{officer_rationale,citizen_ack}, modelUsed, fallbackUsed, reason }
  end

  P->>DB: rpc finish_analysis(p_id, p_claim, p_department, p_fields)
  Note over P,DB: persists category, department, SLA, due_at, priority, sensitivity,<br/>embedding, trace_id, decision_evidence, officer_rationale, citizen_ack
  DB-->>P: tx{{outbox_id?}}
  alt tx.outbox_id
    P->>T: withTracedSpan("action.webhook_dispatch", observationType="tool")
    T->>OUT: dispatchOutboxItem({outboxId, origin, simulateFailure})
    OUT->>OUT: deliverOutbox() / recordMockWebhookDelivery()
  end

  P->>T: rootSpan.setAttribute("langfuse.observation.output", summary)
  P-->>R: AnalyzeGrievanceResponse including trace_id
  T->>SDK: end spans -> span processors run
  SDK->>LF: LangfuseSpanProcessor exports langfuse-sdk spans (masked)
  SDK->>C: BatchSpanProcessor queues/enqueues /v1/traces
  SDK->>C: BatchLogRecordProcessor queues/enqueues /v1/logs
  SDK->>C: PeriodicExportingMetricReader /v1/metrics

  R->>R: logEvent("analyze.completed", {...}) + response trimming
  R-->>U: 200 JSON response (trace_id redacted from public payload)
  R->>SDK: after() scheduleLangfuseFlush() -> forceFlush()
  SDK->>LF: flush pending Langfuse spans
  SDK->>C: flush pending OTLP traces/logs/metrics
  C->>S: fan out traces→Tempo, logs→Loki, metrics→Prometheus
  S->>GF: Grafana queries + trace correlation
  Note over LF: Langfuse trace accessed via stored trace_id<br/>(buildLangfuseTraceUrl requires LANGFUSE_PROJECT_ID)
```

### Function reference in the AI pipeline

| Function / module | Role in the run | Observability span |
| --- | --- | --- |
| `POST` in `src/app/api/v1/grievances/[id]/analyze/route.ts` | Auth/rate-limit/guards/claim, then calls pipeline and maps errors | No explicit `withTracedSpan`; spans/logs/metrics from logger and Next request span |
| `enforceDistributedRateLimitDecision` | Upstash Redis distributed rate limit (in-memory fallback) | Rate-limit headers / logs |
| `isAsyncAnalyzeEnabled` / `enqueueAnalysisJob` | Optional async mode returns `202` with durable job when `NIVARAN_ASYNC_ANALYZE=true` | — |
| `scheduleLangfuseFlush` | Registers `after()` callback to flush Langfuse + OTLP processors | Flushes all processors |
| `analyzeGrievancePipeline` | Orchestrates stages 1–6 and persists result | Root span `nivaran.grievance.analyze` (`chain`) |
| `runPreLlmSafetyScreen` | Deterministic regex safety + prompt-injection screen before LLM | Root span attributes |
| `normalizeComplaintText` / `wrapUntrustedComplaint` | NFKC normalization and delimiter-wrapped untrusted text | — |
| `runGeminiCall1` | Extracts category, language, summary, locality, urgency, sensitivity signals; retries primary/fallback model with timeout + Zod schema | `gemini.call_1.extract_triage` (`generation`) |
| `embedText768` | Gemini embedding call returning 768-dim vector | `gemini.embedding_768d` |
| `retrieveSimilarCases` | pgvector top-5 RAG via `match_similar_grievances`, excludes sensitive/identity-hiding | `tool.pgvector_rag` (`tool`) |
| `evaluateAndLinkDuplicates` | 14-day duplicate scoring + 90-day recurrence; creates/links incident groups | `tool.duplicate_engine` (`tool`) |
| `computeDepartmentSlaRisk` | Department SLA stats via `compute_department_sla_stats` | `tool.sla_risk` (`tool`) |
| `reportedImpact` | Extracts stated household/people count from complaint text | Root/policy span output |
| `evaluateDeterministicPolicy` | Deterministic final gate: category/department/SLA, sensitivity, priority, workflow stage, rules; blocks AI auto-close | `policy.master_gate` (`tool`) |
| `buildDeterministicCall2Fallback` | Deterministic officer rationale + citizen ack when Call 2 is skipped/fails | — |
| `runGeminiCall2` | Grounded narration for officer rationale + citizen ack, with timeout, Zod validation, and `checkNarration()` safety checks | `gemini.call_2.grounded_narrate` (`generation`) |
| `finish_analysis` (Supabase RPC) | Atomically persists analysis fields, embedding, `trace_id`, evidence; returns optional `outbox_id` | — |
| `dispatchOutboxItem` / `deliverOutbox` | Sends webhook/notification outbox item | `action.webhook_dispatch` (`tool`) |
| `flushLangfuse` / `flushGatewayTelemetry` | Force-flushes Langfuse and OTLP trace/log/metric processors | — |

Other traced entry points outside the main analyze route:

| Endpoint / module | Traced span | Notes |
| --- | --- | --- |
| `POST /api/v1/intake/voice` | `sarvam.saaras_v4.stt` | Sarvam speech-to-text via `withTracedSpan` |
| `POST /api/v1/grievances/[id]/assign` | `nivaran.officer.assign` | Officer assignment action |
| `POST /api/v1/grievances/[id]/review` | `nivaran.officer.review` | Officer review action |
| `POST /api/v1/grievances/[id]/unmask` | `nivaran.officer.identity_unmask` | Identity unmask action |
| `POST /api/v1/incidents/[id]/members` | `nivaran.officer.incident_member_review` | Incident linking action |
| `src/lib/webhooks/outbox.ts` | `action.webhook_dispatch` | Webhook delivery tool |
| `POST /api/v1/resolution` (`demo_intake`) | schedules flush; calls `analyzePaperReport` → `analyzeGrievancePipeline` | Trained/paper intake path inherits the pipeline's span tree |
| Local gateway `scripts/portals.ts` | `METHOD route` via `recordGatewayRequest` | `http.request.source = gateway` |

### 2.1 Simple technology overview (easy view)

This is the same AI request flow, but only showing the main technologies and who talks to whom.

```mermaid
flowchart TD
  U["Citizen / Officer Browser"] --> N["Next.js App<br/>(API route + AI pipeline)"]

  N --> DB["Supabase<br/>(Postgres + pgvector)"]
  N --> AI["Google Gemini<br/>(analysis + embeddings)"]
  N --> SV["Sarvam AI<br/>(voice transcription)"]
  N --> SDK["OpenTelemetry SDK in app<br/>(NodeSDK)"]

  SDK -->|"AI spans, direct HTTPS"| LF["Langfuse Cloud<br/>(AI traces + analytics)"]
  SDK -->|"Traces, logs, metrics<br/>OTLP/HTTP :4318"| COL["OTel Collector"]

  COL --> T["Tempo<br/>(traces)"]
  COL --> L["Loki<br/>(logs)"]
  COL --> P["Prometheus<br/>(metrics)"]

  T --> G["Grafana<br/>(dashboards + trace search)"]
  L --> G
  P --> G
  G -.-|"shared trace_id correlation"| LF
```

**In simple terms:**

1. **Browser** sends a request to **Next.js**.
2. **Next.js** saves/reads case data in **Supabase**, and calls **Gemini** for AI analysis/embeddings (or **Sarvam** for voice).
3. While doing this, **OpenTelemetry SDK** records what happened as traces, logs, and metrics.
4. That telemetry goes to two places:
   - **Langfuse Cloud** (directly) for AI-focused traces.
   - **OTel Collector** for general observability.
5. **OTel Collector** stores traces in **Tempo**, logs in **Loki**, and metrics in **Prometheus**.
6. **Grafana** reads all three and shows dashboards, logs, and traces in one place.
7. The case's `trace_id` connects the **Grafana** view and **Langfuse** trace.

### 2.2 Level 2 — a little deeper on every layer

Same pipeline, now showing each technology's role, protocol, and what it stores.

```mermaid
flowchart TD
  subgraph L1["1. Request path"]
    B["Browser<br/>citizen / officer portal"] -->|"HTTPS request"| N["Next.js app<br/>route handler + middleware"]
    N -->|"auth, rate limits"| U["Upstash Redis<br/>(rate limiting)"]
    N -->|"case reads/writes + RPC"| DB["Supabase Postgres<br/>pgvector + SQL RPCs"]
    N -->|"JSON prompts / embeddings"| GEM["Google Gemini<br/>Call 1, embedding, Call 2"]
    N -->|"voice audio"| SAR["Sarvam saaras:v4<br/>speech-to-text"]
  end

  subgraph L2["2. Telemetry inside Next.js"]
    INS["instrumentation.ts<br/>sdk.start() once"] --> NS["NodeSDK singleton"]
    WT["withTracedSpan()<br/>AI/action spans"] --> NS
    LOG["logger.ts<br/>structured JSON logs"] --> NS
    HTTP["createHttpRequestSpanProcessor<br/>Next request onEnd"] --> LOG
  end

  N --> WT
  N --> LOG
  NS --> LFP["LangfuseSpanProcessor<br/>only scope = langfuse-sdk"]
  NS --> TP["BatchSpanProcessor<br/>traces"]
  NS --> LP["BatchLogRecordProcessor<br/>logs"]
  NS --> MP["PeriodicExportingMetricReader<br/>metrics"]

  LFP -->|"HTTPS POST<br/>Langfuse API"| LF["Langfuse Cloud<br/>AI traces + observations"]
  TP -->|"OTLP/HTTP POST /v1/traces"| COL["OTel Collector<br/>:4318"]
  LP -->|"OTLP/HTTP POST /v1/logs"| COL
  MP -->|"OTLP/HTTP POST /v1/metrics"| COL

  subgraph L3["3. Storage and dashboards"]
    COL --> T["Tempo<br/>trace storage"]
    COL --> L["Loki<br/>log storage"]
    COL --> P["Prometheus<br/>metric time series"]
    T --> G["Grafana<br/>datasources: Tempo, Loki, Prometheus"]
    L --> G
    P --> G
  end

  DB -. "grievances.trace_id" .-> G
  G -.-|"same traceId"| LF
```

**Step by step, layer by layer:**

| Layer | Technologies | What it does | Details worth knowing |
| --- | --- | --- | --- |
| Request path | Browser, Next.js | Receives the HTTP request, runs the route handler, enforces auth/rate limits | The request itself is not the span; Next.js emits a request span and our handlers add AI/action spans |
| Data | Supabase Postgres + pgvector | Stores grievances, categories, departments, embeddings, action logs, `trace_id`; exposes SQL RPCs | `finish_analysis`, `match_similar_grievances`, `find_recent_category_candidates`, `count_recurrences`, `compute_department_sla_stats` |
| AI providers | Google Gemini | Call 1 extraction/triage, 768-dim embedding, optional Call 2 narration | Prompts are grounded/validated with Zod; deterministic policy overrides AI; timeouts and fallbacks apply |
| Speech | Sarvam `saaras:v4` | Voice intake transcription | Traced as `sarvam.saaras_v4.stt` |
| Telemetry bootstrap | OpenTelemetry SDK (`instrumentation.ts`) | Starts one `NodeSDK` per Node.js process | `autoDetectResources: false` avoids leaking host metadata |
| Traced work | `withTracedSpan()` | Creates active spans with scope `langfuse-sdk` and returns `traceId` | Sets `langfuse.observation.*` attributes and ends spans with OK/ERROR status |
| Logs and metrics | `logger.ts`, HTTP span processor | Turns structured logs and completed Next requests into OTel logs/metrics | `http.request` logs carry `trace_id`; metrics include `nivaran_http_requests_total` |
| Langfuse path | `LangfuseSpanProcessor` | Filters to `langfuse-sdk` spans and exports directly over HTTPS | PII masked before export; `exportMode: "immediate"`; flushed in `after()` |
| OTLP path | `BatchSpanProcessor`, `BatchLogRecordProcessor`, `PeriodicExportingMetricReader` | Batches traces/logs/metrics and sends OTLP/HTTP to collector | Trace/log batch delay ~1s, metrics interval ~5s; endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT` |
| Collector | OTel Collector | Receives OTLP on `:4318` and routes each signal to the right backend | Collector config is external to this repo (or point the app to Grafana Cloud) |
| Backends | Tempo, Loki, Prometheus | Store traces, logs, and metrics respectively | Each backend is queried by Grafana through its own datasource |
| Correlation | Grafana + Langfuse + DB | Grafana shows operational telemetry; Langfuse shows AI traces | Shared `traceId` plus stored `grievances.trace_id` builds Langfuse deep links |

**One-line mental model:**

```text
Request work → OpenTelemetry spans/logs/metrics
             ├─ AI spans ──HTTPS──→ Langfuse Cloud
             └─ all telemetry ─OTLP/HTTP──→ Collector → Tempo / Loki / Prometheus → Grafana
```

> Still high-level: the exact collector pipeline config, Grafana datasource provisioning, and dashboard JSON are deployment-side pieces, not shipped in `deploy/k8s/` here.

## 3. Timeline

### 3.1 Lifecycle timeline

```mermaid
timeline
    title Observability lifecycle from startup to query
    Startup : Node runtime starts : instrumentation.ts calls ensureLangfuseTelemetry()
    Startup : One NodeSDK registers LangfuseSpanProcessor + OTLP trace/log/metric exporters + HTTP span processor
    Request : Next.js emits BaseServer.handleRequest span
    Request : Route handler calls withTracedSpan() (scope langfuse-sdk)
    Request : Gemini/Sarvam/AI work runs inside span; langfuse.* attributes set
    Span end : LangfuseSpanProcessor exports langfuse-sdk spans directly to Langfuse Cloud
    Span end : HTTP span processor derives request logs + HTTP metrics on request span onEnd
    Response : scheduleLangfuseFlush() runs via Next.js after()
    Flush : forceFlush sends pending Langfuse spans and OTLP traces, logs, metrics
    Collector : OTLP collector receives /v1/traces, /v1/logs, /v1/metrics on port 4318
    Backends : Tempo stores traces, Loki stores logs, Prometheus stores metrics
    Query : Grafana queries Tempo/Loki/Prometheus and correlates via trace_id
    Langfuse : Langfuse UI/API shows trace via stored trace_id link
```

### 3.2 Export timing at request level

| Time | Stage | What happens |
| --- | --- | --- |
| t0 | App boot | `src/instrumentation.ts` calls `ensureLangfuseTelemetry()` for the Node.js runtime. One `NodeSDK` starts with all processors. |
| t1 | Request in | Browser calls a Next.js page or API route. Next.js emits a `BaseServer.handleRequest` span. |
| t2 | Handler work | AI/action routes call `withTracedSpan()` which creates an active span in scope `langfuse-sdk` and returns `traceId`. |
| t3 | Provider call | Gemini/Sarvam calls run inside the span; `langfuse.observation.*` attributes are attached. |
| t4 | Span end | `LangfuseSpanProcessor` exports matching spans directly to Langfuse. `BatchSpanProcessor` queues the same span for OTLP. |
| t5 | Request span end | `createHttpRequestSpanProcessor` reads the Next.js request span and emits a structured `http.request` log plus `nivaran_http_requests_total` and `nivaran_http_request_duration_ms` metrics. |
| t6 | Response sent | Route handler calls `scheduleLangfuseFlush()` in `after()`. Response is not blocked by telemetry. |
| t7 | Flush | `flushLangfuse()` force-flushes Langfuse spans and OTLP trace/log/metric processors. |
| t8 | Collector | OTel Collector receives OTLP HTTP on `:4318/v1/traces`, `/v1/logs`, `/v1/metrics` and fans out to Tempo, Loki, Prometheus. |
| t9 | Grafana | Grafana queries Tempo (traces), Loki (logs), Prometheus (metrics). Logs include `trace_id` for trace correlation. |
| t10 | Langfuse | Grievance row stores `trace_id`; UI builds `buildLangfuseTraceUrl(trace_id)` when `LANGFUSE_PROJECT_ID` is set. |

### 3.3 Batch/export intervals

| Signal | Processor | Export mode |
| --- | --- | --- |
| Langfuse spans | `LangfuseSpanProcessor` | `exportMode: "immediate"`, then force-flushed via `after()` |
| OTLP traces | `BatchSpanProcessor` | `scheduledDelayMillis: 1000`, HTTP timeout default 5000 ms |
| OTLP logs | `BatchLogRecordProcessor` | `scheduledDelayMillis: 1000`, HTTP timeout default 5000 ms |
| OTLP metrics | `PeriodicExportingMetricReader` | `exportIntervalMillis: 5000`, HTTP timeout default 5000 ms |
| Edge logs | `exportOtlpLogHttp` | Direct `fetch` to `/v1/logs`, timeout default 1500 ms |

## 4. Signal routing table

| Source in app | Exported signal | Backend | Contains |
| --- | --- | --- | --- |
| `withTracedSpan()` AI/action spans | OTel spans (scope `langfuse-sdk`) | **Langfuse Cloud** directly | Model/observation attributes, masked PII, inputs limited to `grievance_id` + `pre_screen_sensitive` |
| Same spans + Next request spans | OTel spans via `BatchSpanProcessor` | OTel Collector → **Tempo** → Grafana | Full trace tree, shared `traceId` |
| `logEvent` / `logRequest` structured JSON | OTel logs via `BatchLogRecordProcessor` | OTel Collector → **Loki** → Grafana | Sanitized fields, `trace_id`, `span_id`, `route`, `status`, `source` (`next` or `gateway`) |
| `createHttpRequestSpanProcessor` | Logs + metrics derived from Next `BaseServer.handleRequest` `onEnd` | Loki + Prometheus → Grafana | `nivaran_http_requests_total`, `nivaran_http_request_duration_ms`, `http.request` logs |
| `exportOtlpLogHttp` (edge) | OTLP/HTTP JSON logs with allowlist | OTel Collector → Loki | Only allowlisted keys, credential-shaped values dropped |
| Local gateway (`scripts/portals.ts`) | OTLP spans/logs/metrics with `http.request.source = gateway` | OTel Collector → Grafana | Gateway-owned responses; forwarded requests owned by Next.js (`source=next`) to avoid double counting |

## 5. Privacy and masking

- **Langfuse spans:** `maskSpanValue` redacts phone numbers, emails, and Aadhaar-style IDs. When `identity_hiding` is true, `complaint_text` becomes `REDACTED_COMPLAINT_PLACEHOLDER`.
- **Langfuse input attributes:** `withTracedSpan` serializes only `grievance_id` and `pre_screen_sensitive`.
- **Structured logs:** `sanitize` replaces sensitive keys (`complaint_text`, `resolution_text`, `note`, `reason`, `audio`, auth/receipt/idempotency keys, `summary_en`, `officer_rationale`, `citizen_ack`, `cookie`, `apikey`) with `[REDACTED]`.
- **Edge logs:** `redactTelemetryAttributes` enforces a strict key allowlist and drops long strings or credential-shaped values (`Bearer `, `sk-`, `AIza`, `eyJ`).
- **OTel resources:** `autoDetectResources: false` keeps hostnames, paths, and process arguments out of case traces.

## 6. Configuration

| Variable | Purpose | Example in K8s ConfigMap |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP collector base URL; unset disables OTLP export | `http://otel-collector.observability.svc.cluster.local:4318` |
| `OTEL_SERVICE_NAME` | `service.name` resource attribute | `nivaranos` |
| `OTEL_SDK_DISABLED` | `1`/`true` disables OTLP export | — |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | Per-export timeout in ms | default `5000` |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | Enable Langfuse export | Kubernetes Secret |
| `LANGFUSE_BASE_URL` / `LANGFUSE_BASEURL` | Langfuse host | `https://cloud.langfuse.com` |
| `LANGFUSE_PROJECT_ID` | Builds Langfuse trace deep links | set per environment |

If `OTEL_EXPORTER_OTLP_ENDPOINT` is unset, only Langfuse export runs. If Langfuse keys are unset, only OTLP export runs. If both are unset, no telemetry SDK starts.

## 7. Deployment and configuration caveats

1. **Collector fan-out is external to this repo.** `src/lib/telemetry/otel.ts` and `docs/aws_b2_kubernetes_deployment_plan.md` describe the intended topology (Collector → Tempo/Loki/Prometheus → Grafana, or Grafana Cloud via OTLP endpoint). `deploy/k8s/` ships only app manifests and ConfigMap/Secret templates — there are no Collector, Tempo, Loki, Prometheus, or Grafana manifests here.
2. **Langfuse egress is direct.** The app reaches Langfuse Cloud over HTTPS without passing through the collector. In-cluster deployments need outbound egress (NAT or equivalent) to reach Langfuse and AI providers.
3. **Kubernetes SIGTERM gap.** `scheduleLangfuseFlush()` covers request completion in Next.js `after()`, and the local gateway has a `SIGTERM` flush. The standalone Next.js `server.js` does not yet register a `SIGTERM` flush hook, so in-flight batch spans/logs/metrics can be lost on pod termination. Batch delays are short (`1000 ms` for traces/logs, `5000 ms` for metrics).
4. **Dual-count avoidance.** The local gateway records only responses it serves directly (`http.request.source = gateway`); forwarded requests are measured by the Next.js request processor (`source = next`).

## 8. Related files

| File | Role |
| --- | --- |
| `src/instrumentation.ts` | Bootstraps telemetry on Node.js runtime start |
| `src/lib/telemetry/langfuse.ts` | Single `NodeSDK`, `LangfuseSpanProcessor`, `withTracedSpan`, PII masking, flush scheduling, Langfuse trace URLs |
| `src/lib/telemetry/otel.ts` | OTLP trace/log/metric exporters and metric helpers |
| `src/lib/telemetry/http-spans.ts` | Converts Next.js request spans into HTTP logs and metrics |
| `src/lib/telemetry/otel-edge.ts` | Edge-safe allowlisted OTLP/HTTP JSON log exporter |
| `src/lib/telemetry/gateway.ts` | Telemetry for the local five-portal gateway |
| `src/lib/observability/logger.ts` | Structured JSON logger mirrored to OTel logs and metrics |
| `src/lib/orchestrator/analyze.ts` | AI analysis spans and Langfuse attributes |
| `deploy/k8s/configmap.yaml` | OTLP endpoint and service name env vars |
| `docs/aws_b2_kubernetes_deployment_plan.md` | Deployment plan and observability topology |
