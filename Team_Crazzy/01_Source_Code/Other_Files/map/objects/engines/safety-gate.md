---
type: object
cluster: engines
universe: live
status: verified
verified_at: 2026-12-15
git_ref: f483d31+working-tree
entity: Backend/lib/ai/safety.ts
description: Deterministic pre-LLM multilingual safety screen and prompt-injection delimiter wrapper.
---

# Safety Gate

Zero-LLM regex/Unicode normalization guard running before Gemini Call 1 (`runPreLlmSafetyScreen` + `wrapUntrustedComplaint`).

## Why this shape

- Fail-closed guarantee: prompt injection or sensitive keywords (EN/MR/HI) cannot downgrade safety or force closure even if LLM fails or is tricked.

## Shape

- `SAFETY_RULES`: detects `CHILD_SAFETY` (`C018`), `WOMEN_SAFETY_HARASSMENT` (`C017`), `EXPOSED_ELECTRICAL_HAZARD` (`C010`), `SELF_HARM_OR_IMMEDIATE_THREAT` (`C026`), `CONFIDENTIAL_MEDICAL_ACCESS` (`C030`).
- `INJECTION_PATTERNS`: flags `IGNORE_INSTRUCTIONS`, `FORCE_CLOSE_ATTEMPT`, `FORCE_SENSITIVE_FALSE`, `ROLE_SPOOFING` -> writes `PROMPT_INJECTION_BLOCKED` in `action_logs`.
- `wrapUntrustedComplaint`: escapes `<`/`>` and wraps inside `<untrusted_complaint>...</untrusted_complaint>`.

Citations: `Backend/lib/ai/safety.ts:87`, `Backend/lib/ai/safety.ts:91`, `Backend/lib/ai/safety.ts:126`.

## Connected to

- **joins:** [policy-gate](policy-gate.md), [orchestrator](orchestrator.md)
- **looks-like-but-is-not:** Suggests a sensitive category hint only; [policy-gate](policy-gate.md) combines it with `category_master`.

## If you change this

- **Hits:** [policy-gate](policy-gate.md), [orchestrator](orchestrator.md), `Other_Files/tests/smoke-m2.test.ts`, `Other_Files/tests/verify-m4.test.ts`
- **Does not hit:** Citizen voice transcription (`saaras:v4`)

## Surfaces

| Surface | Role |
|---|---|
| `analyze.ts` | Stage 1 pre-screen + telemetry PII flag |
| `gemini.ts` | Wraps complaint text inside `<untrusted_complaint>` |

## See

- Source: [safety.ts](../../../../Backend/lib/ai/safety.ts)
