---
type: guide
status: in-progress
description: Five-role training, cleanup rehearsal and target journeys for the managed pilot.
---

# Who does what in NivaranOS

**Main application** — Run `npm run dev`. Open [Citizen](http://localhost:3000/) and [Staff](http://localhost:3000/resolution). Follow the [runbook](resolution_runbook.md) for account access and the full handoff. The Officer shortcut opens the staff desk. **Legacy reports** opens the earlier queue.

## Present five portals on Windows

Run `npm run demo:all` to open Citizen, Officer, Water Supply, Crew and District Administration with automatic training identities. Follow the [Paper City runbook](resolution_runbook.md#paper-city-in-five-tabs) for the C003 handoff and individual commands.

## Older presenter-code rehearsal on port 3477

1. Double-click `Start Nivaran Demo.cmd` and keep the window open. The first run builds the app. Open the [training desk](http://127.0.0.1:3477/resolution) and enter the eight-digit presenter code from that window.
2. Open [Citizen](http://127.0.0.1:3477/) in a new tab, watch the illustrated story and select **Type report**. Choose C003, describe a leaking pipe and enter a fictional address. Use a test pin or a photo without personal information. Check the pin, consent and save. Keep the receipt before leaving this tab.
3. Keep the receipt open. Return to the training desk tab as Mira and select **View citizen evidence**. Protected cases omit site evidence.
4. Route the case to D002. Use **Switch demo role** to open Lead D002, accept, assign Crew D002 and switch to the worker. Start work, attach two fictional photos and submit a service reference. The lead checks quality. Mira opens the photos individually and approves only safe ones before verification. Switching accounts preserves the case history and clears the previous desk.
5. Return to the receipt, choose **View progress**, compare the photos and acknowledge the update. Confirm the repair or dispute it. After closure, **Request reopening** takes the case to officer review. Sign out and close the launcher when finished. This discards the isolated database. Live reports and staff accounts stay on the main server.

**Proposed** — one application with two entry points, Citizen and Staff. Keep Officer as a familiar shortcut to staff sign-in during migration. Citizen tracking remains available without a staff account. Staff land directly in their assigned workspace. A person with multiple authorized roles can switch workspaces through the header. Switching clears the previous workspace’s data. A role switch never grants a permission.

## Open the working cleanup rehearsal today

1. From the project root run `npm run build` if the build is missing or stale, then `npm run demo:cleanup`.
2. Visit [the local cleanup desk](http://127.0.0.1:3467/cleanup-demo). Use the temporary code printed in the terminal. This is a separate local rehearsal for a presenter, sanitation supervisor or trainee. Citizens do not need this code.
3. Choose A → Rear plot → Open a separate job → Confirm decision. Choose B → Rear plot → Attach to this job. Confirm. Choose C → Front gate across the road → Open a separate job. Confirm.
4. On A, confirm Start cleanup, Crew reports completion and Verify clear in order. On D, choose Rear plot and confirm Open recurrence. Refresh to see four reports, three jobs, one recurrence and three local acknowledgments.
5. Restart for a clean run. This time skip Verify clear. D should request reinspection, leaving two jobs and no verified recurrence. Stop with Ctrl+C. See the [rehearsal runbook](cleanup_rehearsal.md) for test limits.

The sections below describe the target journeys. For the current pilot, use the [working role paths and known limits](resolution_runbook.md).

## 1. Citizen · Report an issue and check the result

**Home → Citizen → Describe → Check details → Receipt → Track existing complaint**

1. Choose the language. Type the issue or tap the microphone. Review the cleaned text and choose Edit, Use original or Use cleaned text. Confirm the landmark and locality. A recording never submits a case on its own.
2. Choose **Save & Check Details**. The receipt is saved before classification. Correct the summary or answer a clarification, then choose **Confirm & Finalize**. Save the private tracking credential separately from the public GRV number.
3. From Home → Track existing complaint, enter the GRV number. Public lookup shows safe progress. On the original authorized device, open the private timeline for requests, due dates, shared evidence and response options. A new device needs a verified transfer or assisted recovery.
4. When asked “Has this been fixed?”, choose **Yes, it's fixed** or **Still unresolved**. The second choice opens a short reason form with optional safe supporting material. A dispute returns to officer review on the same receipt. No citizen must supply a photograph to object.
5. If the issue was fixed and has returned, choose **Report it again**. Confirm the new observation date and location. The system offers a linked report and keeps the previous outcome. For a disputed administrative closure use **Request review** instead.

A citizen sees no other reporter, internal case note, staff contact detail or unredacted attachment. Safe service categories can show a public completion summary. Protected cases use the restricted communication policy.

## 2. Grievance officer · Route, verify and resolve disputes

**Staff → Officer → Overview → Queue → Case detail → Verify**

1. Open **Needs review**, **SLA risk** or **Disputes**. Filter by locality, department or category. Use the numbered pager to move through results. Choose a row for the evidence and timeline.
2. Check the original meaning, final text, urgency and policy recommendation. Request information if needed. Select **Approve & Assign** or give a reason for a permitted reassignment. Check the named receiving inbox and acknowledgment separately.
3. Review related reports. For eligible dumping cases, compare the confirmed site, observation time and prior check. Attach a matching report, open a different job, request clarification or order reinspection. Every resident keeps a receipt.
4. Open **Verification**. Compare evidence with the original complaint and task requirements. Choose **Return for rework** with a reason or **Verify resolution** for the eligible reports individually. Confirm which citizens can safely receive an update.
5. Review disputes and overdue responses. Record the final decision and explanation. Refer exceptions to a supervisor. Use **Insights → Matching reports** for analysis. Historical rows stay read-only.

## 3. Department officer · Make sure work happens

**Staff → Department → My department → Inbox → Work orders → Quality review**

One dashboard serves all 20 departments. A sanitation officer lands in D003 and a water officer in D002. Staff with more than one approved membership choose a department from that short list. Each change reloads the permitted queue and counts. D009 can receive approved referrals despite having no default category in the current CSV.

1. In **Inbox**, open the incoming case, check jurisdiction, due time and required evidence. Choose **Accept** or **Return for routing** with a reason. The sending officer sees unaccepted items and remains responsible for follow-up.
2. In **Work orders**, select the appropriate job or create one. Choose a crew or authorized desk processor, set the target within the existing deadline and add safe instructions. Before creating another order, check active work at the same site.
3. Monitor **Assigned**, **In progress**, **Blocked** and **Due soon**. Reallocate staff or request resources for blockers. A blocked job keeps its original SLA.
4. In **Quality review**, check the submitted proof. Reject incomplete work with actionable feedback or **Send for verification**. A supervisor cannot independently verify their own team's work.
5. Use **Department insights** to see overdue jobs, rework, completed work and repeat locations. Click any metric to return to its filtered list. A report count and a job count have different meanings.

## 4. Field worker · Carry out the assigned task

**Staff → My tasks → Today → Task detail → Start work → Submit proof**

1. On a phone, open the assigned task. See only the permitted landmark, instructions, deadline, safety notes and proof checklist. Choose **Accept task**.
2. Check the site. If the location is wrong or unsafe choose **Blocked**, select a reason and notify the supervisor. Do not change the reported location silently.
3. Choose **Start work**. Collect the permitted before and after evidence or complete the approved checklist. For a desk case, the authorized processor records a service result or reference instead of a site visit.
4. Review the public-safe note separately from the internal note. Choose **Submit for review**. A pending upload stays visibly pending until the server acknowledges it.
5. Review **Returned** tasks for corrective instructions. Resubmit on the same work order. Only the officer and the citizen-facing closure process can finish the grievance.

## 5. Administrator · Manage access, exceptions and service performance

**Staff → Administration → Operations → Departments → Exceptions → Audit**

1. Start in **Operations**. Check unaccepted assignments, overdue work, delivery failures, disputes and signed-off outcomes separately.
2. Open **Departments** to manage jurisdiction, memberships, worker capabilities and backup supervisors. Test a change in preview before publishing it. A new membership never grants protected-case access automatically.
3. In **Policy**, view the 30-category master as read-only. Set approved acknowledgment targets, evidence templates, reminders and response windows through versioned changes. Record who approved each change.
4. In **Exceptions**, route overdue or contested cases to a qualified reviewer. Retry only reconciled failed messages. A retry must never create another field job.
5. In **Audit**, inspect authorized event history, role changes, access and redacted exports. Administrative access alone does not grant unmasking or ordinary case closure.

## What the audience should see in the integrated demo

| Moment | Role on screen | Visible result |
|---|---|---|
| A and B describe the rear plot in different languages | Citizen, then officer | Two private receipts linked to one job |
| C describes the opposite entrance | Officer, then sanitation supervisor | A second site and a second job |
| The crew finishes the rear plot | Worker, then department supervisor | Proof submitted and checked. The reports still await verification. |
| The officer verifies and A accepts while B objects | Officer, then citizens | A's case closes. B stays in review. Inspect whether the objection undermines the shared proof. |
| D reports waste later | Officer | If the prior clearance remains independently established, a successor job is possible. If the proof is disputed, reinspection takes priority. |

For the short four-report demonstration use uncontested clearance. Run the conflicting citizen responses as a separate test so the judge can distinguish recurrence from disputed work. See the local resolution implementation plan for state transitions, scope and release gates.
