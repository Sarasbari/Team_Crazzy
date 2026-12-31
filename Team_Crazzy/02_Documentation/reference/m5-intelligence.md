# M5 · Ask Nivaran and local alerts

Open My Village, pick a locality and expand Ask Nivaran. A guest can read public updates. A signed-in resident can enter a single private GRV receipt or subscribe to alerts for the selected area. The app keeps a failed question in the open form for manual retry. The existing complaint vault handles opt-in offline filing drafts.

## Local rehearsal

Use the [M4 local rehearsal](m4-village.md) with these two additional settings in the same PowerShell window before building and running the browser test.

```powershell
$env:NEXT_PUBLIC_M5_INTELLIGENCE='true'
$env:NEXT_PUBLIC_M5_BROWSER_ALERTS='true'
```

Run `node --import tsx --test Other_Files/tests/intelligence.test.ts Other_Files/tests/civic-gemini.test.ts Other_Files/tests/integration/intelligence.test.ts` for the focused contracts. The browser fixture uses loopback services, synthetic accounts and simulated desktop notifications. Chrome runs with a 390 × 844 viewport. Keep the test environment separate from hosted credentials.

## Optional live Gemini rehearsal

After the isolated build above, keep the same PowerShell window and the loopback Supabase overrides. Next reads the server's existing `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL` and `GEMINI_FALLBACK_MODEL`. Never put an API key in a browser flag. The following run uses Gemini quota and can incur provider charges.

```powershell
$env:M5_GEMINI_ENABLED='true'
$env:M5_LIVE_TEST='true'
$env:PYTHONIOENCODING='utf-8'
python -B -u Other_Files/tests/integration/m1-browser.py
```

The live test requires an English brief with a trend citation and Hindi and Marathi answers with visible source citations. It fails if the server falls back to local text. Close the shell to discard temporary flags. For normal local development use the milestone flags and `M5_GEMINI_ENABLED=true` on a server with the migrations applied. Leave `M5_LIVE_TEST` unset outside the test.

Signed-in users choose **Ask Gemini** or **Summarise with Gemini**. The ordinary Ask button and automatic refreshes use local data. The server converts a matched question into a task such as timing or venue. Only public official excerpts, corrections and qualitative public reporting trends go to Gemini. Raw questions, receipts, issue cards, preferences and account identifiers stay out of model requests. Private status, conflicting notices and issue-only matches use the local path.

The [Gemini adapter](../../01_Source_Code/Backend/lib/ai/civic-gemini.ts) asks for structured sentences with a source key and an exact supporting excerpt. The server checks those fields and reloads the sources before displaying the result. [T] points to the local trend calculation and [S1] to the first cited notice. Times and counts remain in the local evidence. An exact excerpt cannot guarantee a correct paraphrase. Review the original notice before relying on a service time. Provider errors, malformed output and source changes leave the local response available. The AI path limits requests per IP and allows eight seconds per model attempt.

## Pilot controls

1. Apply [the intelligence migration](../../01_Source_Code/Database/supabase/migrations/202612190007_intelligence.sql) after M4. Keep direct table and function access restricted. Enable M2 through M5 at build and runtime. Both M5 flags default to off. Disabling browser alerts preserves the inbox.
2. A trusted administrator can insert a vetted snapshot into `civic_project_register` with taluka, locality, verifier UUID, expiry and M4 project content. Include title, body, lang, department, HTTPS source and milestone. Supply a budget source for amounts and a photo date for attachments. A different publisher with an active local grant can import the snapshot once, review the draft and explicitly publish. Use the M4 withdrawal process if a source is revoked.
3. Ask Nivaran matches English, Hindi and Marathi terms against up to 100 active official entries and 50 recent visible issues. It returns excerpts and reviewed translations with the original available. It flags possible conflicting notices using topic, title, time and body comparisons. Questions cannot trigger civic actions. Audio depends on browser voices. Private answers have no read-aloud control.
4. The rolling seven-day brief compares first publication counts with the preceding seven days among currently visible public records. Backlog covers all active public cases. Repeat resolutions count distinct issues with multiple resolution milestones during the window. Dispute counts use the disclosure threshold. Local reporting volume alone cannot establish unmet need or staff performance.
5. Local alerts require opt-in for each locality. The server recalculates eligible events when reading Inbox and claiming deliveries. Weekly summaries become available Monday at 08:00 IST. Nearby totals cover the previous calendar day. Browser alerts follow quiet hours from 22:00 to 08:00 IST when selected, except opted-in urgent notices. A signed-in open page polls every minute. Each lease lasts two minutes, with up to three attempts. A stable notification tag limits duplicates after lost acknowledgements. A sent acknowledgement means the browser accepted the request. Real device display, background push, SMS and WhatsApp delivery require separate checks and approval.
