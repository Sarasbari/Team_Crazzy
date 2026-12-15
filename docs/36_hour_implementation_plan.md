---
type: reference
status: live
description: 36-hour hackathon milestone schedule and 4-member ownership plan.
---

# 36-Hour Implementation Plan

**Feature Freeze: Hour 26.** Final 10h strictly for QA, failure injection, deployment, and demo.

## Schedule
| Hours | Milestone | Deliverable |
|---|---|---|
| `0–2h` | Contract Freeze | Apply SQL DDL ([database_schema.md](database_schema.md)), Zod schemas ([api_contract.md](api_contract.md)), verify `.env` |
| `2–5h` | Core Setup | Next.js + Tailwind OKLCH tokens + Supabase + Langfuse `after()` smoke test |
| `5–8h` | Persist-First | `POST /grievances`, `GET /grievances/[id]`, `PATCH /grievances/[id]`, `grievance_id_seq` |
| `8–12h` | Intake & Call 1 | `POST /intake/voice` (`saaras:v4` + 50 keyterms), pre-screen, Gemini Call 1 |
| `12–16h` | Policy & Safety | Exact `C001`–`C030` lookup, `identity_hiding`, `/unmask` audit, Citizen Step 1–3 UI |
| `16–20h` | Intelligence | 800-row 768d seed embeddings, Top-5 RAG, `D=0.60S+0.25G+0.15T`, SLA risk |
| `20–23h` | Execution | `POST /assign` tx, `action_logs`, `notification_outbox`, `/mock-webhook`, Officer UI |
| `23–26h` | Polish & Trace | Gemini Call 2, Settings Modal, full Langfuse spans, F01–F16 UI audit |
| `26h` | **FEATURE FREEZE** | End-to-end happy path locked |
| `26–30h` | QA & Failures | Run [testing_verification_plan.md](testing_verification_plan.md) failure scenarios, 320px/1440px check, latency check |
| `30–33h` | Deploy & Video | Vercel prod deploy, live trace verification, record 2–5 min backup demo |
| `33–36h` | Pitch Prep | 10-slide deck with measured metrics only, judge Q&A rehearsal |

## 4-Member Ownership
- **M1 (AI/Orchestrator):** Gemini Call 1 & 2, `saaras:v4` REST client, Langfuse spans + `after()` flush.
- **M2 (Backend/DB):** Migrations, CSV seed, persist-first APIs, policy gate, `/assign` tx, outbox, `/mock-webhook`.
- **M3 (Frontend/UX):** Single SPA (`Citizen` 3-step + `Officer` master-detail + `SettingsModal`), OKLCH tokens, `motion/react`.
- **M4 (Data/QA):** 800-row embeddings, duplicate/SLA engines, 50 keyterms script, labelled benchmark, failure tests.