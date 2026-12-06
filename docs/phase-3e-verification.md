# Phase 3E verification — Speaking & Writing

Run `0003_speaking_writing.sql` first (SQL Editor), copy the patch over the project, `npm install`, `npm run dev`.
Use **Chrome or Edge** for items 1–5, and also try Firefox/Safari for item 6. Start a new session and press Done on Listening, Reading and Words to reach Speaking.

1. **Microphone permission** – open Speaking, tap the microphone. The browser asks for access; the status line shows "Listening". Block it instead: a clear "Microphone access is blocked…" message and a "Type instead" button appear.
2. **Live transcript** – speak a few sentences; the grey text becomes black as it is confirmed; "N words recognized" grows. Pause, then continue: earlier text is kept.
3. **Recognition errors** – turn the network off while listening (or unplug the microphone): a clear message appears, nothing is lost, and "Type instead" works.
4. **Speaking persistence** – speak, wait about 3 seconds ("Saved at …"), refresh the page: the transcript comes back. In Supabase → `speaking_logs` there is ONE row for the step with transcript, session id, step id, `started_at`, `transcript_source = speech`.
5. **Completion** – press Done: toast "Speaking saved · N words", `ended_at` and `duration_seconds` are set, the session moves to Writing and the Speaking step is completed only now.
6. **Unsupported browser** – in Firefox/Safari the microphone is hidden, a notice explains why, and typing is saved as `transcript_source = typed`.
7. **Writing draft** – type a few sentences, wait ("Draft saved at …"), refresh or close the tab and reopen: "We restored your unfinished draft". `writing_submissions` has ONE row with `status = draft`.
8. **Word count and time** – the count updates as you type; remaining time counts down and then shows "Time's up…" without blocking writing.
9. **Submission** – press "Submit writing": toast "Writing submitted · N words", row becomes `status = submitted` with `submitted_at`, and the session advances to the next cycle or the completion screen. The Progress/Records lists show only submitted writing.
10. **Mobile** – on a phone: large microphone button, readable transcript, the editor is at least 45% of the screen, nothing is hidden behind the sticky Done/Submit button, and the keyboard opens only when you tap the editor.
