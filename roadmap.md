# Daily Hour design audit
- [x] Audit every screen in both themes and on mobile.
- [x] Refine shared typography, contrast, navigation and learning-session hierarchy.
- [x] Verify navigation and the learning workflow; summarize remaining limitations.

Historical visual-audit limits: its seven placeholder destinations were subsequently connected in Phase 2D. Real microphone capture remains unverified.

# Responsive web requirements
- [x] Adapt tablet navigation and compact landscape layouts.
- [x] Improve mobile reading, vocabulary touch interactions and keyboard-friendly writing.
- [x] Verify all device bands, orientations, themes and the learning workflow.
# Phase 2A — Backend foundation
- [x] Inspect backend and connect Lovable Cloud.
- [x] Write backend plan (docs/backend-plan.md).
- [x] Enable email sign-in and service foundation.
- [x] Phase 2B: database schema, sample dictionary, typed services.
- [x] Sign-in screens.
- [x] Wiring existing learning screens to saved data (completed in Phase 2D).
- [x] Dictionary data architecture (migration 0004, import tool, verification script).
- [ ] Real 800-word dictionary — waiting on your file (see docs/dictionary-import.md).

# Phase 2C — Authentication and security
- [x] Audit and harden authentication, recovery, logout and private preferences.
- [x] Load the signed-in user's learning summary on Today.
- [x] Verify database ownership, relationship protections and private avatars; close gaps.
- [x] Add security tests and document future export/deletion safeguards.
- [x] Verify authenticated profile, preferences, saved records and logout with the active account.
- [ ] Verify new-account confirmation and password recovery — signup now succeeds, but confirmation email was not delivered during verification.

# Phase 2D — Frontend integration and verification
- [x] Re-audit Phase 2D in the remixed project, repair remaining gaps, and refresh verification evidence.
- [x] Connect existing learning screens to typed services and saved records.
- [x] Complete settings persistence and atomic related-record operations.
- [x] Add loading, empty, error, retry and success states without redesign.
- [x] Verify real-record persistence, database ownership configuration and desktop/tablet/mobile layouts.
- [ ] Verify two-account isolation end-to-end — blocked by unavailable second confirmed test account and undelivered confirmation email.
- [ ] Complete confirmed password sign-in/re-sign-in verification — blocked by undelivered confirmation email.
- [x] Report verified results and remaining blockers; do not start Phase 3.

# Phase 3A — Daily session engine and time management
- [x] Implement timestamp-based Cloud timer state, pause/resume and one-time bell.
- [x] Make daily session creation and sequential transitions atomic and recoverable.
- [x] Connect Today and completion summaries to actual daily sessions.
- [x] Verify multi-cycle transitions, recovery, timing, duplicate prevention and responsive controls.
- [x] Report results and stop before Phase 3B.

# Phase 3B — Listening
- [x] Audit the remixed implementation against the supplied Phase 3B brief and complete its missing pieces.
- [x] Add five-clip content, owner-scoped progress and atomic daily word collection.
- [x] Connect native audio/video, transcript selection, explicit translation and autosaved notes.
- [x] Verify real native playback, mobile layout, component persistence tests and live ownership/duplicate rules; stop after Phase 3B.
- [x] Verify authenticated Listening notes/words/progress through reload and the session-to-Words transition — verified signed in: collected word and note persist in saved records, word chip restored after reload, Done advances to Reading, word appears in vocabulary and notes.
- [ ] Replace development clips with real learning materials — waiting on supplied content.
- [ ] Verify translated Arabic results — waiting on a configured translation provider; explicit unavailable state is implemented and tested.

# Phase 3C — Reading
- [x] Add passage structure and owner-scoped Reading progress, notes, word and phrase provenance.
- [x] Connect readable interactive passage, explicit translation, phrase selection and Read Again to the existing session.
- [x] Test Reading behavior, saved records, session completion and mobile layout; stop after Phase 3C.
- [ ] Replace development passages with real learning materials — waiting on supplied content.
- [ ] Optional distraction-free reading mode from the brief — not built; confirm whether you want it.

# Phase 3D — Smart notes & unknown word collection
- [x] Audit existing notes/words/phrases implementation against the Phase 3D brief (see docs/phase-3d-verification.md).
- [x] Unify per-activity general notes: one autosaved note per activity step with saved status, last-updated time and refresh recovery (Listening/Reading keep their per-clip/per-passage notes; both now show the timestamp).
- [x] Connect word notes from Listening, Reading, Words, Speaking, Writing and manual entry into one normalized, deduplicated vocabulary collection with source context (migration 0002 + collect_word_note).
- [x] Honest example-phrase handling: exact context phrases preserved; manual words marked "needs example"; no generation service is connected, so nothing is invented.
- [x] Word collection management: view, edit, remove (personal entry only), mark known/needs practice, review original context.
- [x] Daily word queue derived from the collection (today's words + due reviews; no duplicates, known words or empty entries).
- [x] Dedicated Notes page grouped by date with note type, source activity, related phrases, search and filters.
- [ ] Apply migration 0002 and run the live verification checklist in docs/phase-3d-verification.md — not yet run against the live project.
- [ ] Connect an example-generation provider — waiting on a configured service (the interface is ready in services/wordNotes.ts).
