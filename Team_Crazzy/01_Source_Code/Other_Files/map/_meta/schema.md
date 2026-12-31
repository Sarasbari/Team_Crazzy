# System Map Schema

Closed node types: `object` and `process`.

## `object` frontmatter & sections
```yaml
type: object
cluster: domain | api | engines | ui
universe: live | leftover | ghost
status: stub | verified | stale
verified_at: YYYY-MM-DD
git_ref: <commit-or-state>
entity: <repo-relative path>
description: <one-line summary for _index.md>
```
Required headings: `# {Name}`, `## Why this shape`, `## Shape`, `## Connected to`, `## If you change this` (`Hits` / `Does not hit`), `## Surfaces`, `## See`.

## `process` frontmatter & sections
```yaml
type: process
status: stub | verified | stale
verified_at: YYYY-MM-DD
git_ref: <commit-or-state>
consumes: [<relative .md card paths>]
produces: [<relative .md card paths>]
description: <one-line summary for _index.md>
```
Required headings: `# {process-name}`, `## Input → Movement → Output`, `## Why this shape`, `## Steps`, `## If you change this`, `## Surfaces`, `## See`.
