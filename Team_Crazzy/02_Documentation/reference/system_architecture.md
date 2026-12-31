---
type: reference
status: live
description: High-level orchestrator flow, bounded tools, and native mock webhook design.
---

# System Architecture — NivaranOS

Single server-side orchestrator + bounded deterministic tools + Postgres transactional core. No multi-agent loops.

## High-Level Flow
```mermaid
flowchart TD
  A[Citizen Voice/Text] --> B[POST /grievances Persist-First]
  B --> C[POST /grievances/id/analyze]
  C --> D[Pre-LLM Safety Screen]
  D --> E[Gemini Call 1: Extract & Triage]
  E --> F[Category Master Lookup C001-C030]
  F --> G[gemini-embedding-001 768d + pgvector Top-5 RAG]
  G --> H[Duplicate Engine: 0.60S + 0.25G + 0.15T]
  H --> I[SLA Risk Engine: p75 + Backlog + Denominator]
  I --> J{Deterministic Action Gate}
  J -->|Safe & Eligible| K[AUTO_ASSIGNED Tx]
  J -->|Sensitive / Uncertain| L[REVIEW_PENDING Queue]
  J -->|Error / Unknown| M[FAILED_ANALYSIS / UNCLASSIFIED]
  K --> N[action_logs + notification_outbox]
  L --> N
  M --> N
  N --> O[POST /mock-webhook/MOCK-WEBHOOK-Dxxx]
  N --> P[Gemini Call 2: Grounded Rationale + Native Ack]
  E -.-> Q[LangfuseSpanProcessor + after forceFlush]
  G -.-> Q
  J -.-> Q
  O -.-> Q
```

## Bounded Orchestrator Tools
| Tool | Access | Policy |
|---|---|---|
| `lookup_category(category_id)` | Read | Authoritative `C001`–`C030` |
| `lookup_department(department_id)` | Read | Authoritative `D001`–`D020` |
| `retrieve_similar_cases(vec, filters, 5)` | Read | Excludes `sensitive=true` from public RAG |
| `find_incident_candidates(grievance_id)` | Read | 14d active / 90d recurrence |
| `compute_sla_risk(grievance_id)` | Read | `n >= 10` guard; returns `LIMITED_HISTORY` otherwise |
| `create_assignment(id, dept_id, key)` | Write | Transactional + idempotent; policy-gated |
| `append_audit_event(...)` | Write | Append-only `action_logs` |
| `enqueue_webhook(...)` | Write | Same tx as assignment; async delivery |
| `close_grievance` | **NONE** | **Blocked for AI** |

## Native Mock Webhook Receiver
- Replaces external `n8n` (zero tunnel/120s expiry risk).
- `POST /api/v1/mock-webhook/[mock_webhook_id]` validates `MOCK-WEBHOOK-D001`..`D020`, persists payload + latency + `200 OK` into `webhook_deliveries`.