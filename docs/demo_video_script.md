# NivaranOS — 3-Minute HackFusion 4.0 Demo Video Script

Target duration: **3:30** (inside mandatory 2–5 min window). Use **synthetic data only** (`PAPER_DEMO=1` or isolated staging). Never display `.env.local`, API keys, or real personal details on screen.

## 0:00–0:25 · The Problem (Real-World Understanding · 20%)
- Show Slide 4 briefly (*Reddit `CPGRAMS` / `FixMyStreet` / `311` pain: "Closed without fixing"*).
- Voiceover: "Every public grievance portal fails the same way — tickets get auto-closed with copy-paste reports. NivaranOS combines regional voice AI with hard deterministic policy gates so no complaint is silently dropped or fake-closed."

## 0:25–1:05 · Citizen Voice Intake & Persist-First (Inclusion · 10% + Agentic · 20%)
- Switch to Citizen Portal. Record or submit a **Marathi/Hindi** leaking water-pipe complaint (`C003`).
- Point out: (1) Sarvam `saaras:v4` transcript with Nanded keyterms, (2) instant Persist-First `GRV-xxxxx` receipt committed *before* AI runs, (3) clean Before/After trust flow preview.

## 1:05–1:55 · Hybrid AI Orchestrator & Hard Policy Gate (Innovation · 15% + Security · 10%)
- Show the **System Architecture slide** or live analysis output:
  1. Pre-LLM safety & prompt-injection guard
  2. Gemini Call 1 structured extraction (`C001–C030` master override!)
  3. `halfvec(768)` non-sensitive RAG (`match_similar_grievances_v2`)
  4. Duplicate formula `0.60S + 0.25G + 0.15T` (14d active / 90d recurrence → `INC-xxxxx`)
  5. SLA risk (`p75 + backlog`, `n >= 10` guard)
  6. **AI auto-closure blocked** — test a sensitive complaint (`C010`/`C017`) staying `REVIEW_PENDING` + redacted!

## 1:55–2:35 · 5-Role Closed-Loop Resolution & Open311 / Appeal (Feasibility · 15%)
- Walk swiftly through **Officer → Dept Lead → Field Worker → Officer Verify → Citizen Confirm/Dispute** using synthetic Before/After proof.
- Mention our **Open311 GeoReport v2** adapter (`/api/v1/open311/georeport/v2/services` & masked `/requests`), **30-day Asia/Kolkata appeal** endpoint, and **3-lane photo authenticity gate** (missing EXIF never unfairly rejects!).

## 2:35–3:10 · Live Observability & Hardening Proof (Observability · 10%)
- Open **Langfuse** showing the synthetic trace (Call 1, RAG, Policy Gate, Call 2, zero leaked PII!).
- Briefly flash: `42/42` PGlite DB tests, `66/66` contract tests, Upstash Redis 20/25 sliding-window proof, `README.md` API quickstart, and honest **Cloudflare R2 + PostGIS roadmap**.

## 3:10–3:30 · Close
- State verified baseline numbers (`30 categories · 20 departments · 800 seed rows · 32 API routes · 26 portable SQL migrations + PostGIS extension migration`).
- End with: "Built for real districts — honest boundaries, auditable AI, citizen-verified closure."
