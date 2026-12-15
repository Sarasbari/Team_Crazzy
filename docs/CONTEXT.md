---
type: catalog
status: live
description: Reference specification index, reading order, and code-first authority rule.
---

# docs — Factory Specifications

Stable architecture, policy, schema, and testing specifications for NivaranOS.

## Authority Rule
- Runtime code in `src/` and SQL in `supabase/migrations/` are the **source of truth**; if a spec note disagrees with running code, code wins and the spec should be updated.
- For code navigation and change-impact analysis, open [the System Map](../map/AGENTS.md) rather than scanning `docs/` end-to-end.

## Index
See the generated index in [_index.md](_index.md) (rebuilt via `python -I map/_tools/index.py docs`).
