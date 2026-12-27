# Staff assistants · 27 December 2026

The four live Paper City roles now have Gemini text advice and Sarvam speech-to-text questions. Every question opens no write. Eligible explicit requests return an action proposal, then reuse the current role-specific action form. Its existing required fields, revision check, cancellation and confirmation remain authoritative.

## Permission boundary

The browser supplies only a case reference, revision, active membership, language, question and up to three previous questions. The server authenticates the staff cookie, calls the enrolled list procedure to obtain the caller's current role and authorized case projection, checks membership and the exact visible revision, excludes restricted cases, verifies language and question length, and sends only stage, category, department, deadline state, escalation, dispute, before/after evidence counts, permitted action codes and the question to Gemini. After Gemini responds, the server re-reads the case and confirms that the role and revision are unchanged.

Questions containing common personal data, receipt tokens, another grievance reference, an email or phone-like number are rejected. Restricted grievances and sensitive category IDs remain in mandatory manual review and do not reach this provider path. Voice data uses the existing authenticated Sarvam endpoint's audio limits and rate controls. Transcripts stay in browser memory until the user sends them. Chat history stays in component memory and clears with the chat or page.

## Action safety

The user's final request must contain one clear action verb and no question or negation. That action must be available to the authenticated role at the current workflow stage. Gemini's structured output is checked against the same action set. Final judgment, verification and evidence release are excluded. An advice-only response produces no action. Proposals appear only in the authenticated case panel. Selecting one opens the existing form. Only its Confirm button writes. Cancel closes the form without a command request.

These intent checks cover explicit commands in English and a small set of Hindi and Marathi phrases. Review wording before enabling automated action proposals in other languages.

## Live browser rehearsal

| Role | Case | Voice | Gemini | Confirmed operation |
|---|---|---|---|---|
| Grievance officer Mira | GRV-00049 | English question transcribed | Two live responses. The first general question proposed no action. | ASSIGN, submitted in the existing confirmation form |
| Department head Lead D003 | GRV-00083 | English question transcribed | General answer proposed nothing. A second explicit request proposed ACCEPT. | ACCEPT, confirmed in the existing form |
| Field worker Crew D003 | GRV-00012 | English question transcribed | General answer proposed nothing. A second explicit request proposed START. | START, confirmed. Case advanced from assigned task to In progress |
| Collector Dev | GRV-90001 | English question transcribed | Browser stopped responding before a final response was captured. | Not completed live |

Screenshots (`Staff1.png`, `Staff2.png`, `Staff3.png`, stored locally outside this repo) show officer, department head and field worker after Gemini responses. All three screenshots depict the persisted UI after action confirmation. Speech used the synthetic English question. No resident audio was used.

## Automated checks

The permission integration test uses actual database migrations and role sessions. Collector live model output remains an explicit limitation. It checks role-specific visible actions, unrelated departments and workers, protected cases, stale revisions, personal detail exclusion and that chat cannot write. Structured-output tests reject another role's action, unsupported action, premature completion claims and unapproved fields. Question-intent tests exercise general questions, explicit requests and negations.

Repeat with `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` and `npm.cmd run test:db`.

## Known limit

The user asked for a rehearsal through each role. Gemini and Sarvam were exercised in the officer, department and worker browser sessions. The Collector's voice transcription passed. Its final Gemini response could not be verified because the local browser process stopped accepting connections. Automated tests confirm that the admin action is limited to the case's allowed ESCALATE proposal and that all roles require a current scoped case. Restart an isolated judge server for the Collector browser retest.

No hosted database, action delivery, deployment, source control publication or new trace publication occurred.
