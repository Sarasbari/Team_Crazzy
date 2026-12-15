---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/app/api/v1/intake/voice/route.ts
description: Public Sarvam saaras:v4 multipart REST STT route with 50 Nanded keyterms.
---

# Intake Routes

Server-side voice transcription handler (`POST /api/v1/intake/voice`) wrapping Sarvam `saaras:v4` REST multipart uploads with 50 Nanded district `keyterms`.

## Why this shape

- Direct REST `multipart/form-data` ensures `keyterms` are forwarded reliably while keeping `SARVAM_API_KEY` server-only.

## Shape

- Guards: `503` if `SARVAM_API_KEY` absent, `400` on missing audio or duration `> 30s`, `413` above `15MB`.
- Passes `SARVAM_NANDED_KEYTERMS` (`50` terms) JSON-encoded alongside `model=saaras:v4`, `mode=transcribe`.
- Traces via `withTracedSpan` + `scheduleLangfuseFlush()`.

Citations: `src/app/api/v1/intake/voice/route.ts:8`, `src/app/api/v1/intake/voice/route.ts:13`, `src/lib/constants/nanded.ts:66`.

## Connected to

- **joins:** [citizen-flow](../ui/citizen-flow.md), [telemetry](../engines/telemetry.md)
- **looks-like-but-is-not:** Does not persist a grievance row; only returns transcript to Citizen Step 1.

## If you change this

- **Hits:** `src/components/citizen/use-voice-recorder.ts`, `src/lib/schemas/intake.ts`, `tests/smoke-m2.test.ts`
- **Does not hit:** Supabase tables or Gemini endpoints

## Surfaces

| Surface | Role |
|---|---|
| Citizen Mic (`useVoiceRecorder`) | Uploads WebM audio blob (`<=30s`) |

## See

- Source: [route.ts](../../../src/app/api/v1/intake/voice/route.ts)
- Keyterms: [nanded.ts](../../../src/lib/constants/nanded.ts)
