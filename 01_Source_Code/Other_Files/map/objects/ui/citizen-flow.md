---
type: object
cluster: ui
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Frontend/components/citizen/citizen-flow.tsx
description: Modular 3-step citizen intake/tracking flow (Describe, Quick Check, Receipt) + voice recorder hook.
---

# Citizen Flow

The [Jan Sabha masthead](../../../../Frontend/components/showcase/edition.tsx) offers Citizen, Officer, Department, Field worker and Administration. The [paper scenes](../../../../Frontend/components/showcase/paper.tsx) and English, Hindi and Marathi controls are shared with the [authenticated desks](../../../../Frontend/components/resolution/portal.tsx). The regular citizen entry supports Google sign-in and guest access. Sample roles share an in-memory list of cases and temporary photo previews until reset or refresh. My account returns to the regular app. Live queues retain their own access checks.

The portable edition (`NivaranOS.html`) opens directly in a browser. Run `node Other_Files/scripts/package-showcase.mjs` after editing the shared presentation components to refresh the file. Check the handoffs with `python -B Other_Files/tests/integration/showcase.py`.

The [citizen homepage](../../../../Frontend/components/citizen/citizen-home.tsx) combines a guest entrance, locality selector, signed-in case updates, urgent notices and links into the village board and discovery timeline. It shares the [Google button](../../../../Frontend/components/citizen/google-button.tsx) with [My Cases](../../../../Frontend/components/citizen/my-cases.tsx). The default guest browsing area is CIDCO in Nanded. Changing it does not grant residency. Account changes remount the private overview.

Enable NEXT_PUBLIC_M2_PREVIEW, NEXT_PUBLIC_M3_COLLECTIVE, NEXT_PUBLIC_M4_VILLAGE and NEXT_PUBLIC_M5_INTELLIGENCE before building the citizen app. Optional Gemini summaries use M5_GEMINI_ENABLED on the server. Leave the browser notification flag off until approved. The separate role demo and staff screens use their existing layouts. The [mobile rehearsal](../../../tests/integration/m1-browser.py) exercises both sign-in paths, locality changes and public and private links.

Mobile-first 3-step grievance intake (`step1-describe.tsx`, `step2-quick-check.tsx`, `step3-receipt.tsx`), voice recorder (`use-voice-recorder.ts`), and pinned tracking bar (`track-bar.tsx`).

## Why this shape

- Modular split keeps `citizen-flow.tsx` as a thin state coordinator while isolating `MediaRecorder` lifecycle in `useVoiceRecorder`.
- Accepts `initialPreset` via remount `key` from `NivaranApp` to avoid `setState` inside `useEffect`.

## Shape

- Step 1: Textarea + 56x56 terracotta mic (`<=30s`), Nanded `Taluka -> Locality` selects, 3 demo chips, persist-first CTA.
- Step 2: Saved `GRV-` pill + editable summary + policy chips + optional missing-field prompt.
- Step 3: Copyable ID, 4-step DB-mapped status bar, SLA/dept meta, native-language ack.

Citations: `Frontend/components/citizen/citizen-flow.tsx:22`, `Frontend/components/citizen/use-voice-recorder.ts:12`, `Frontend/components/citizen/step1-describe.tsx:43`, `Frontend/components/citizen/step2-quick-check.tsx:27`, `Frontend/components/citizen/step3-receipt.tsx:24`, `Frontend/components/citizen/track-bar.tsx:17`.

## Connected to

- **owned-by:** [app-shell](app-shell.md)
- **joins:** [grievance-routes](../api/grievance-routes.md), [intake-routes](../api/intake-routes.md)
- **looks-like-but-is-not:** `CitizenRecordState` is the client projection of `citizenTrackResponseSchema`, not full `GrievanceRow`.

## If you change this

- **Hits:** `Backend/lib/i18n/ui-labels.ts`, `Backend/lib/constants/nanded.ts`, [grievance-routes](../api/grievance-routes.md)
- **Does not hit:** Officer authentication or queue routes

## Surfaces

| Surface | Role |
|---|---|
| Citizen Mode | Intake, voice STT, tracking without login |
| [My Cases](../../../../Frontend/components/citizen/my-cases.tsx) | Google sign-in: through [Clerk](../../../../Frontend/components/citizen/clerk-auth.tsx) where its keys are set (the server maps it to a citizen account in [clerk-citizen](../../../../Backend/lib/auth/clerk-citizen.ts)), otherwise through Supabase with an in-memory session. Eligible cases are saved at confirmation unless the citizen opts out. |

The [citizen cases route](../../../../Frontend/app/api/v1/citizen/cases/route.ts) verifies the [citizen identity](../../../../Backend/lib/auth/citizen.ts). The [account route](../../../../Frontend/app/api/v1/citizen/account/route.ts) validates Nanded locality pairs and the [profile migration](../../../../Database/supabase/migrations/202612190002_citizen_profiles.sql) scopes residence decisions. See the [pilot guide](../../../../../02_Documentation/reference/m1-pilot.md). The [account index](../../../../Database/supabase/migrations/202612190001_citizen_cases.sql) filters protected and pending cases at save and read time. Links grant status history only. [Case history](../../../../Frontend/components/citizen/case-history.tsx) uses the owner-scoped filtered view. [Account controls](../../../../Frontend/components/citizen/account-controls.tsx) handle provider linking and other-device sign-out. The existing encrypted Vault uses separate account and guest draft slots. See the [2.0 requirements](../../../../../02_Documentation/reference/nivaranos_2_prd.md) for planned work.

## Community participation

[Discovery](../../../../Frontend/components/citizen/discovery.tsx) hosts the optional [M3 panel](../../../../Frontend/components/citizen/collective.tsx) on a released issue and in Inbox. The [collective endpoint](../../../../Frontend/app/api/v1/collective/route.ts) derives the signed-in actor and sanitises uploads. The [database migration](../../../../Database/supabase/migrations/202612190005_collective.sql) checks issue visibility, scoped assignments and decision versions. Follow the [local rehearsal](../../../../../02_Documentation/reference/m3-collective.md) before enabling this pilot.

## My Village

[Village](../../../../Frontend/components/citizen/village.tsx) opens the saved home or a manually selected locality. The [village endpoint](../../../../Frontend/app/api/v1/village/route.ts) validates the [input contract](../../../../Backend/lib/village.ts). The [database rules](../../../../Database/supabase/migrations/202612190006_village.sql) enforce role scope, independent moderation, timed publication and verified voting. Project reports start an editable intake. Saved updates appear in the private discovery inbox. See the [M4 rehearsal](../../../../../02_Documentation/reference/m4-village.md).

## M5

[Ask Nivaran](../../../../Frontend/components/citizen/intelligence.tsx) and Inbox call the [intelligence endpoint](../../../../Frontend/app/api/v1/intelligence/route.ts). The [database](../../../../Database/supabase/migrations/202612190007_intelligence.sql) checks current source permissions, receipt ownership, project imports and alert eligibility. The [answer formatter](../../../../Backend/lib/intelligence.ts) runs on local records. See the [M5 rehearsal](../../../../../02_Documentation/reference/m5-intelligence.md).

## See

- Orchestrator: [citizen-flow.tsx](../../../../Frontend/components/citizen/citizen-flow.tsx)
- Voice Hook: [use-voice-recorder.ts](../../../../Frontend/components/citizen/use-voice-recorder.ts)
- Jan Sabha [screen registry](../../../../Frontend/components/showcase/screens.ts), and local browser coverage (`Other_Files/tests/integration/portal-pages.py`). The offline edition uses sample records and cannot issue a live receipt.
