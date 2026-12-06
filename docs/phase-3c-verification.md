# Phase 3C — Reading verification

Verified 31 Oct 2026, signed in as the project's test account, against the live preview.

## What was tested end to end (signed in)

1. Started a session and completed the Listening step; the session advanced to Reading.
2. In Reading: tapped the word "notebook" (contextual definition shown), added it to Word Notes, saved a phrase, wrote a reading note, and pressed Read Again.
3. Reloaded the page: the note, the collected word and the saved phrase were all restored; re-adding the same word created no duplicate.
4. The saved phrase appears on the Phrases page; the word note appears on the Notes page.
5. Pressing Done advanced the session to the Words step with no errors.
6. Mobile width (390px): no horizontal overflow.

## Deferred Listening verification (Phase 3B leftover), also completed this round

- Signed in, collected the word "small" from the Listening transcript and wrote a clip note.
- After reload the word chip was restored in the UI; the note, the word record, the linked vocabulary entry and the linked note were all confirmed in saved records.
- Pressing Done advanced Listening to Reading.

## Automated checks

- Component tests (Reading: 7, Listening: 8) pass.
- Live ownership and security tests pass.
- Build is clean.

## Honest limits

- Passages are the two clearly labeled Daily Hour development samples; no real learning materials have been supplied.
- Quick Translate shows an explicit unavailable state because no translation provider is connected; no guessed Arabic is ever shown.
- Reading time and Read Again attempts are recorded as activity only; neither is presented as proven comprehension.
- The brief's optional distraction-free mode is not built.
- Physical phone and hardware-keyboard testing were not done; mobile was verified at 390px in a desktop browser.
- Confirmation-email delivery, second-account isolation and password sign-in remain blocked as recorded in earlier phases.
