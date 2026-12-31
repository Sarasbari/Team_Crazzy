---
type: reference
status: live
description: Architecture Decision Records (ADR-01 through ADR-10) and rejected alternatives.
---

# Architecture Decision Records (ADRs)

| ADR | Decision | Rejected Alternative | Rationale |
|---|---|---|---|
| **ADR-01** | Single server-side orchestrator + bounded tools | Multi-agent framework (CrewAI/AutoGen) | Lower latency, deterministic policy enforcement, easier Langfuse tracing in 36h |
| **ADR-02** | Persist-first (`POST /grievances` → `POST /analyze`) | Single blocking AI+DB endpoint | Guarantees No Silent Drops if Gemini/Sarvam/Vercel times out |
| **ADR-03** | Unified `grievances` table (`data_origin='SYNTHETIC_DEMO'\|'LIVE'`) | Separate `case_memory` table | Single pgvector RAG query, explicit provenance, zero schema drift |
| **ADR-04** | Nullable `category_id`/`department_id` FKs + `grievance_id_seq START 801` | Non-null FKs / `'UNCLASSIFIED'` in `category_id` | Prevents Stage 0 insert crashes and PK collisions with `GRV-00800` |
| **ADR-05** | Hierarchical locality score ($G \in \{1.0, 0.5, 0.0\}$) + Taluka Hotspot chips | Haversine / PostGIS / Leaflet map | Supplied CSVs contain 0 lat/lon coordinates; never fabricate pins |
| **ADR-06** | Max 2 Gemini calls (`gemini-3.5-flash-lite` / `gemini-3.8-flash`) | 6 sequential LLM prompts | Meets `<=10s` p95 latency target and avoids serverless timeouts |
| **ADR-07** | Native mock webhook receiver (`/api/v1/mock-webhook/[id]`) + Postgres outbox | External `n8n` webhook | Eliminates 120s test URL expiry and tunnel failure during live judge demo |
| **ADR-08** | Langfuse `after()` + `langfuseSpanProcessor.forceFlush()` | `langfuse.flushAsync()` | Correct JS/TS serverless span flushing without adding HTTP latency |
| **ADR-09** | Zero AI auto-closure on live cases | Auto-close when `auto_resolution_allowed=true` | `policy_note` requires human/citizen confirmation; assignment != closure |
| **ADR-10** | 1 SPA (`Citizen \| Officer` pill toggle), 5 views, Gear Modal | 7-page dashboard + sidebar + full Auth UI | Non-tech usability + smooth 4-min judge demo; officer APIs still server-token guarded |
| **ADR-11** | Answer routine information requests automatically (`AI_SYSTEM`); the citizen confirms or disputes; AI still never closes | Close on the AI's say-so, or never resolve anything | PS requires an auto-resolve vs review decision. Fixed sample wording, confidence >= 0.85, all policy gates; a dispute reopens and escalates |