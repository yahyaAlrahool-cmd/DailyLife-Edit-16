# Daily Hour — Phase 2D

## Goal
Connect the existing Daily Hour experience to saved Cloud data without changing its approved appearance or starting Phase 3.

## What will change
1. **Saved learning records**
   - Complete typed services for sessions, steps, notes, vocabulary, dictionary, phrases, reviews, speaking logs, writing submissions, corrections and statistics.
   - Connect existing session actions to saved records, including resuming an unfinished session and retrieving notes after refresh.
   - Replace placeholder destinations with restrained record lists and existing-style controls for the data already supported by the database. Do not add new lesson engines or learning features.
   - Keep useful sample lesson content clearly marked as sample content; remove fabricated personal progress and assessment results. Do not generate new AI assessments in this phase.

2. **Account preferences**
   - Load profile and complete saved settings before showing dependent data.
   - Persist theme, cycle selection, activity durations, notification preference and available language settings.
   - Show save failures and retry actions instead of silently treating failed requests as saved defaults.
   - Saving notification preference does not add notification delivery infrastructure.

3. **Reliable loading and updates**
   - Add loading, empty, error, retry and success states to every connected screen.
   - Keep updates narrowly scoped so changing one field does not overwrite unrelated data.
   - Ensure repeated clicks and retried requests do not create duplicate sessions or reviews.

4. **Consistent related records**
   - Create a session and its steps atomically.
   - Save phrases and schedule their existing review stages atomically.
   - Complete steps and sessions consistently with derived statistics.
   - Preserve owner checks, correction-source validation, private avatars and dictionary write restrictions.

## Verification
- Run existing authentication/security tests plus focused tests for persistence, validation, atomicity, retries and date boundaries.
- Use the currently available signed-in session to test real profile/preferences and learning-record save/read/update/delete flows, then confirm records survive refresh and sign-in restoration.
- Create only clearly identified test learning records and safely remove those records afterwards; never delete an account without explicit confirmation.
- Attempt the requested test-account signup and verification flow without disabling email confirmation. A second confirmed account or an accessible verification email may still be needed for genuine cross-user access tests; report those checks as blocked if unavailable.
- Check navigation, forms, dialogs, both themes and horizontal overflow on desktop, laptop, tablet and mobile screen sizes.
- Confirm the current app has no build or runtime errors.

## Technical approach
- Reuse the existing 13 tables and generated database types; add only necessary functions, constraints or columns through migrations.
- Keep database operations in `src/services`; presentation code uses typed service/query helpers.
- Use route loaders with Query cache priming and suspense subscriptions for initial reads; authenticated server operations independently verify identity and retain RLS.
- Use database functions for transactional multi-record writes, with ownership derived from the authenticated caller rather than trusting supplied user IDs.
- Centralize UTC timestamps and UTC activity-day handling, including Today, review schedules and statistics.
- Keep browser storage restricted to theme, supported authentication sessions and owner-scoped in-progress recovery.

## Completion report
Report connection and authentication status, tables reused or changed, ownership policies, connected services, actual persistence and responsive-test results, errors, security findings and any remaining blockers. Do not claim untested features work. Stop after Phase 2D and wait for approval before Phase 3.