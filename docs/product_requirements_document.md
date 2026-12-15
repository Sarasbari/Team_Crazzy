---
type: reference
status: live
description: Product problem statement, Citizen/Officer SPA views, and P0/P1/Drop scope.
---

# Product Requirements Document (PRD)

## 1. Problem
Passive grievance portals suffer from unstructured multilingual complaints, manual misrouting across 30 categories, ignored history (800+ cases), fragmented duplicate reports, 65.3% historical SLA breach rate, and zero audit trail.

## 2. Users & Modes (Single SPA)
- **Citizen (Mobile-first):** Submits Marathi/Hindi/English voice or text complaint in 3 in-place steps; tracks ID without login.
- **Officer (Desktop master-detail):** Filters queue (`Needs Review`, `SLA Risk`, `Sensitive`, `Repeat Issues`, `All`), reviews AI evidence, links incidents, executes real DB assignment + webhook.

## 3. Core Flows (5 Views)
1. **Citizen Step 1 (`Describe`):** Textarea + terracotta Mic (`saaras:v4`) + `Taluka`/`Locality` dropdowns + 3 demo chips + `Save & Check Details` + pinned `Track existing complaint` bar.
2. **Citizen Step 2 (`Quick Check`):** Shows `Saved as GRV-00801`, editable summary, policy chips (`C003`, `D002`), optional missing-field question, `Confirm & Finalize`.
3. **Citizen Step 3 (`Receipt`):** Copyable ID, 4-step status bar (`Submitted → Assigned → In Progress → Resolved`), SLA days, native-language ack, `Submit New Grievance`.
4. **Officer Standard View:** 4 KPI chips + collapsible Taluka Hotspots + prioritized list + 3-block detail pane (Complaint/Policy/SLA → Similar/Incident toggle → 2 buttons `Approve & Assign` / `Change Dept / Escalate` + collapsible `Audit & Trace` drawer).
5. **Officer Sensitive View (`C010`, `C017`, `C018`, `C026`, `C030`):** Red `[IDENTITY PROTECTED]` banner, redacted text, morphing `Reveal Identity` (1-line audit reason required), deterministic safety evidence, auto-close blocked.
6. **Settings Modal (Gear Icon):** 3 tabs (`Webhook Delivery Log`, `CSV Import`, `Demo Trigger Presets`) rendered one at a time.

## 4. Scope Control
- **P0 (Must Ship):** Persist-first intake, Marathi/Hindi/English text+voice, 2-call Gemini workflow, exact `C001`–`C030` policy gate, `identity_hiding` masking/unmask audit, Top-5 RAG, semantic+locality+time incident linking, explainable SLA risk bands, real DB assignment tx, native mock webhook + outbox, live Langfuse trace.
- **P1 (If P0 Stable):** Recurrence chart, CSV re-import UI, external webhook override.
- **Drop:** Leaflet map, IndicVoices download, n8n, TTS audio ack, multi-agent framework, full Auth UI, custom ML training.