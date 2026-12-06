<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Daily Hour controls use the shared Button primitive, including its unstyled variant for existing word-level interactions, so keyboard focus and disabled states stay consistent.
- Shared theme colors and typography belong in src/styles.css; both themes share one orange palette and select readable text roles for their neutral surfaces.
- Main navigation keeps five primary destinations on desktop (Path, Review, Words, Dictionary, Progress) and five slots on the mobile bottom bar (Path, Review, Words, Dictionary, More), placing Progress (on mobile), Phrases, Notes, Settings, classic Today, and the theme switch inside an accessible More menu/Sheet.
- Database access lives in typed services under src/services; React components call services, never the database client directly, so data rules stay in one place.
- Lovable Cloud is the source of truth for learning data; localStorage holds only theme and in-progress session recovery.
- Authentication calls and validation live in src/services/auth.ts; one AuthProvider owns session events and confirmed recovery state, preventing competing subscribers and URL-marker-based recovery decisions.
- Today reads its owner-scoped learning summary through src/services/learning.ts, so the dashboard never treats sample activity as a signed-in user's saved history.
- Database relationship and profile validation triggers supplement RLS and composite owner foreign keys; preserve both layers when extending learning records.
- Learning pages prime owner-keyed Query caches in route loaders and subscribe with suspense queries, so saved records have consistent loading and retry behavior.
- Multi-record session and phrase workflows use authenticated SECURITY INVOKER database functions, so identity, atomicity and idempotency remain enforced together.
- Normalized vocabulary and phrase identities are database-generated; omit them from writes to avoid generated-column failures.
- Study dates use the shared UTC date helper, so session and statistics dates agree across timezones.
- Today derives its pending cycle and planned durations from saved session steps, so preference changes do not rewrite an in-progress session's plan.
- Session timers persist accumulated milliseconds and running timestamps on existing steps; authenticated invoker functions serialize pause, completion and next-step start so refresh and duplicate requests cannot advance twice.
- Timer intervals only refresh the display; elapsed time derives from saved timestamps and one Cloud notification claim prevents repeated bells across tabs.
- Listening uses a dedicated clip workspace with serialized Cloud autosaves, flushed before clip changes and session completion, so notes and playback positions cannot be overwritten by out-of-order writes.
- Listening translations go through the reusable translation service and require explicit learner action, so unavailable providers never produce guessed results.
- The app-owned signup lifecycle trigger invokes the existing profile/settings initializer; preserve it on remixes so authenticated learning records have their required owner profile.
- Reading snapshots one passage per session step; authenticated invoker functions atomically collect vocabulary/phrase provenance and idempotent time/review events, while step completion remains owned by the existing session engine.
- Reading time measures visible, unpaused activity using a monotonic browser clock; notes and time flush serially before step completion, and review attempts never imply comprehension.
- Notes are two distinct types: general notes (one autosaved note per activity step via save_general_note; Listening/Reading keep their own progress-table notes) and word notes (user_words rows). The Notes page merges them in src/services/notesFeed.ts; do not add a separate notes store.
- Words enter the vocabulary only through collect_word_note (manual/Words/Speaking/Writing/Reading-manual) or the existing Listening/Reading RPCs, whose sentence context is copied onto user_words by trigger. The daily Words queue is derived from user_words (buildWordQueue), never stored.
- Example phrases keep exact source context when available; otherwise example_status stays "needs_example". Never fabricate a generated example; generation goes through generateExamplePhrase only.
- Removing a vocabulary item uses remove_user_word and never touches the shared dictionary_words catalogue.
- Learning Path curricula (A1-1 through B2-8, 32 stages) live under src/content/{a1,a2,b1,b2}/ with zero AI at stage runtime, arabicHint = null, and reviewStatus = "draft" until manually reviewed in /dev/review.
- Live AI Tutor calls (chat, whiteboard, writing correction, speaking feedback behind VITE_ENABLE_LIVE_AI_TUTOR) belong exclusively in src/server/tutor/ and read GEMINI_API_KEY only on the server, falling back cleanly to prepared mock responses when unconfigured or capped.
- Draft Learning Path database schemas, early-completion guard SQL, and local seed output live strictly under /db-drafts/ and are never applied automatically; src/services/learningPath.supabase.ts stays inactive behind LEARNING_PATH_PROVIDER_MODE = "mock" until Step 0 is clean.

