# How to Walk This System Map

1. Start at [effects/CONTEXT.md](effects/CONTEXT.md) when planning a change; open only the cards it names (`<= 8,000` tokens total).
2. Read the card's `See` source file directly before editing — **code wins** if a card and source disagree.
3. Never slurp all of `objects/` at once; jump via each cluster's generated `_index.md`.

## Universes

| Universe | Meaning | Rule |
|---|---|---|
| `live` | Active production path | Implement and cite against these |
| `leftover` | Present on disk, unused by live flow | Touch only if explicitly bringing into scope or archiving |
| `ghost` | Planned/named in docs, not wired in code | Never implement against these without building first |

## Verification & Naming

- Slug convention: `kebab-case.md` for all cards (`grievance.md`, `intake-to-analyze.md`).
- A card may carry `status: verified` only with `verified_at`, `git_ref`, and `path:line` citations.
- Never hand-edit `_index.md`; rebuild with `python -I Other_Files/map/_tools/index.py ...`.
