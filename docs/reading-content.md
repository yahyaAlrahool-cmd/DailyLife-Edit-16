# Reading content

`reading_passages` is the editorial structure: title, complete passage (blank lines separate paragraphs), description, difficulty level, topic, estimated reading seconds, contextual English vocabulary definitions, source, optional image, sample flag and publication state. Only published passages are readable by learners; editorial writes are privileged.

The authenticated preparation function snapshots one published passage per Reading step. If no published material exists, it uses the clearly attributed original Daily Hour sample. Sample content includes A2 and B1 passages; the initial fallback is The Morning Café at A2. No sample claims external verification. Future assignments can pass another level's sample without changing the record structure.

`reading_progress` preserves opening date, passage snapshot, session/step/owner, visible unpaused reading time, review attempts, notes and completion. `reading_collections` preserves exact text, context, study date, the originating progress record, a Word Note or Phrase reference and applicable target vocabulary. That progress record supplies the source passage and session reference even when a globally deduplicated phrase already exists.

Read Again clears selections only after recording a review attempt. It does not complete the step or establish comprehension. Reading completion is updated by the existing session step's completion trigger.

Quick Translate reuses the shared translation service. A configured provider is still absent, so only an explicit unavailable result is shown after the learner requests it. Arabic is never shown automatically.