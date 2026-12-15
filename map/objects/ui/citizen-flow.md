---
type: object
cluster: ui
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: src/components/citizen/citizen-flow.tsx
description: Modular 3-step citizen intake/tracking flow (Describe, Quick Check, Receipt) + voice recorder hook.
---

# Citizen Flow

Mobile-first 3-step grievance intake (`step1-describe.tsx`, `step2-quick-check.tsx`, `step3-receipt.tsx`), voice recorder (`use-voice-recorder.ts`), and pinned tracking bar (`track-bar.tsx`).

## Why this shape

- Modular split keeps `citizen-flow.tsx` as a thin state coordinator while isolating `MediaRecorder` lifecycle in `useVoiceRecorder`.
- Accepts `initialPreset` via remount `key` from `NivaranApp` to avoid `setState` inside `useEffect`.

## Shape

- Step 1: Textarea + 56x56 terracotta mic (`<=30s`), Nanded `Taluka -> Locality` selects, 3 demo chips, persist-first CTA.
- Step 2: Saved `GRV-` pill + editable summary + policy chips + optional missing-field prompt.
- Step 3: Copyable ID, 4-step DB-mapped status bar, SLA/dept meta, native-language ack.

Citations: `src/components/citizen/citizen-flow.tsx:22`, `src/components/citizen/use-voice-recorder.ts:12`, `src/components/citizen/step1-describe.tsx:43`, `src/components/citizen/step2-quick-check.tsx:27`, `src/components/citizen/step3-receipt.tsx:24`, `src/components/citizen/track-bar.tsx:17`.

## Connected to

- **owned-by:** [app-shell](app-shell.md)
- **joins:** [grievance-routes](../api/grievance-routes.md), [intake-routes](../api/intake-routes.md)
- **looks-like-but-is-not:** `CitizenRecordState` is the client projection of `citizenTrackResponseSchema`, not full `GrievanceRow`.

## If you change this

- **Hits:** `src/lib/i18n/ui-labels.ts`, `src/lib/constants/nanded.ts`, [grievance-routes](../api/grievance-routes.md)
- **Does not hit:** Officer authentication or queue routes

## Surfaces

| Surface | Role |
|---|---|
| Citizen Mode | Intake, voice STT, tracking without login |

## See

- Orchestrator: [citizen-flow.tsx](../../../src/components/citizen/citizen-flow.tsx)
- Voice Hook: [use-voice-recorder.ts](../../../src/components/citizen/use-voice-recorder.ts)
