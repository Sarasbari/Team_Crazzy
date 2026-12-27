# Paper City citizen intake rehearsal

## Gemini follow-up

The live judge rehearsal used synthetic text, synthetic Marathi microphone input, a blue JPEG and a blue WebM. Screenshots are Chromium captures. Test IDs and dimensions refer to the local training instance.

| Browser check | Observed result |
|---|---|
| Two turns and an officer brief | GRV-00806 retained Kinwat, Monday and 70 families. The assigned officer opened a Gemini summary, verification question and matching source excerpt above four chat turns. |
| Semantic separation | Gemini detected craters described as a lunar surface and a dry tap, two potholes at different locations and two separate Marathi issues. It returned category master IDs with source excerpts. |
| Confirm both | A missing bus shelter and overflowing bins produced GRV-00807 and GRV-00808 after one explicit confirmation. Submission remains sequential. |
| Evidence | The full WebM and photo were checked independently against a pothole complaint. Both were flagged. GRV-00809 retained the photo reason in My Cases and the officer view. |
| Accessibility and fallback | The 390 px Hindi view fit its viewport. Sarvam transcribed synthetic Marathi speech. A simulated HTTP 503 preserved the local draft. The exposed-wire example triggered no conversation request. |

Gemini now generates the response, clarification options, readiness and incident grouping for eligible sent messages. Local checks screen for sensitive cases, validate the category master, check excerpt coverage and prevent automatic submission. Direct manual edits, protected cases, unavailable providers and invalid model output retain local support. The officer summary is generated on demand from case-specific citizen excerpts and displayed as unverified. The quoted text is checked against those excerpts. The narrative is still a model interpretation.

Visual review is optional and uses the full supplied clip, potentially including audio. Media signatures bind the submitted source, category, complaint and assessment. Model sampling cannot establish authenticity or prove time or location. Assigned officers seeing flagged attachments must provide a note in the verification or uphold form. The warning does not halt routing, reject a complaint or create an independent district-wide hold. The final verification-note step was not rehearsed through a full work order.

The live rehearsal found a multiline quote mismatch and premature registration wording in Hindi. Single-issue reports now use the complete citizen text. The UI suppresses common premature claims and distinguishes review from submission. Model wording still warrants human review. The final unit suite passed 98 tests. The database and portal suite passed 54 tests before final wording edits. No deployment or hosted migration occurred.

## Earlier baseline before the Gemini follow-up

The results below document the prior implementation. The current behavior and counts are described above.


These results cover a disposable local judge database with 800 historical cases and synthetic inputs. Hosted Supabase and real residents were outside this rehearsal. The judge sandbox was reset during migration testing. Receipt numbers below refer to the post-reset run.

| Phase | Observed result | Boundary |
|---|---|---|
| Chat and voice | Chromium displayed both speakers, the editable recording transcript, contextual options and a live draft. Sarvam transcribed synthetic Marathi audio. Gemini suggested irregular water supply. | Questions and stop conditions are guided by local rules. Listen uses browser voices. Physical phone microphones and speaker quality were not tested. |
| Separate issues | Water and roads produced GRV-00803 and GRV-00804. A later cancelled submission issued no displayed receipt. Individual confirmation produced GRV-00805 and kept the second draft editable. | Category patterns and separators can miss colloquial or same-category issues. Batch submission runs in sequence. Save each receipt before leaving the page. |
| Evidence | An initial provider failure allowed GRV-00801 to register without a check. After fixing the provider configuration, Gemini flagged the blue image and sampled video. GRV-00802 registered with the photo warning in Inbox and My Cases. | Optional category comparison. No authenticity determination. Two video frames do not establish the contents of a clip. Assessment signatures bind the category and first image, not the whole video. Warnings appear in the officer brief and do not themselves force a workflow transition. |
| Officer and staff | Mira saw the water excerpt without the roads issue. Integration checks excluded a second officer and admin from the private exchange. A live typed Collector request produced an escalation proposal. Confirmation returned a saved queue. | Excerpts come from client chat and are unverified. The brief extracts facts from the report. Automated alerts count monitor events. Manual escalations remain in Exceptions. |
| Regression | 92 unit tests and 54 integration and portal tests passed. Type checking, lint, repository links and diff whitespace passed. Chromium checked desktop and a 390-pixel viewport. | The database suite preceded final client-only polish. The unit tests and static checks were rerun afterward. No production deployment or hosted migration was attempted. |

## Before a district pilot

Apply the dialogue migration to a staging database and rehearse with separate signed-in citizen accounts. Verify retention, redaction, permission changes, media consent, retry after disconnect, real Marathi and Hindi device speech, and multi-issue accuracy against locally reviewed examples. Keep human review available when a model or attachment check is uncertain.

## Repeatable checks

Run npm.cmd run typecheck, npm.cmd run lint, npm.cmd test, npm.cmd run test:db and python -I map/_tools/links.py . from the repository root. Browser captures were saved locally outside the repository.
