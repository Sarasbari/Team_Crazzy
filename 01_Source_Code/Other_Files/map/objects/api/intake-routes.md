---
type: object
cluster: api
universe: live
status: verified
verified_at: 2026-12-16
git_ref: e7248ab+audit-hardening
entity: Frontend/app/api/v1/intake/voice/route.ts
description: Public Sarvam saaras:v4 multipart REST STT route with 50 Nanded keyterms.
---

# Intake Routes

Server-side voice transcription handler (`POST /api/v1/intake/voice`) wrapping Sarvam `saaras:v4` REST multipart uploads with 50 Nanded district `keyterms`.

## Why this shape

- Direct REST `multipart/form-data` ensures `keyterms` are forwarded reliably while keeping `SARVAM_API_KEY` server-only.
- After duration validation, strip recorder codec parameters from the upload MIME type. Keep the original audio bytes.

## Shape

- Guards: `enforceRateLimit` + `rejectOversizedBody` (`guards.ts`), `503` if `SARVAM_API_KEY` absent, `400` on missing/corrupt audio or inspected `audioDuration(blob) > 30s` (`mediabunny` via `audio.ts`), `413` above `15MB`.
- Passes `SARVAM_NANDED_KEYTERMS` (`50` terms) JSON-encoded alongside `model=saaras:v4`, `mode=transcribe`.
- Traces via `withTracedSpan` + `scheduleLangfuseFlush()`.

Citations: `Frontend/app/api/v1/intake/voice/route.ts:10`, `Frontend/app/api/v1/intake/voice/route.ts:15`, `Backend/lib/ai/audio.ts:4`, `Backend/lib/http/guards.ts:85`, `Backend/lib/constants/nanded.ts:66`.

## Connected to

- **joins:** [citizen-flow](../ui/citizen-flow.md), [telemetry](../engines/telemetry.md)
- **looks-like-but-is-not:** Does not persist a grievance row; only returns transcript to Citizen Step 1.

## If you change this

- **Hits:** `Frontend/components/citizen/use-voice-recorder.ts`, `Backend/lib/ai/audio.ts`, `Backend/lib/schemas/intake.ts`, `Other_Files/tests/smoke-m2.test.ts`, `Other_Files/tests/hardening.test.ts`
- **Does not hit:** Supabase tables or Gemini endpoints

## Surfaces

| Surface | Role |
|---|---|
| Citizen Mic (`useVoiceRecorder`) | Uploads WebM audio blob (`<=30s`) |

## See

- Source: [route.ts](../../../../Frontend/app/api/v1/intake/voice/route.ts)
- Audio Duration: [audio.ts](../../../../Backend/lib/ai/audio.ts)
- Keyterms: [nanded.ts](../../../../Backend/lib/constants/nanded.ts)
