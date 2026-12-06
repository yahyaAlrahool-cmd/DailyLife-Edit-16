# Listening content

The existing `listening_clips` collection is the editorial content structure. Supply title, description, actual media URL, audio/video type, optional thumbnail, transcript, level, duration in seconds, source, topic, vocabulary references and sample flag. Set `published` only after checking the media and transcript. Learners cannot edit this collection.

The daily assignment function snapshots five published clips into each learner's `listening_days` record. Existing assignments remain stable if editorial content later changes. If fewer than five published materials exist, the five clearly identified synthetic development samples are used instead. They are real bundled audio assets and one still-image video, not external media placeholders.

Replace samples with supplied learning material through Lovable Cloud content management. Do not invent URLs or transcripts for external materials. No real learning materials have been supplied for this phase.

Quick Translate uses `src/services/translation.ts`, receives English text and sentence context, and only runs on request. No provider is currently configured, so it reports unavailability rather than supplying guessed Arabic.

General notes live on each `listening_progress` record, which includes owner, session, step, clip reference, created/updated timestamps and position. Collected words are separately saved as notes and linked to progress and the learner's vocabulary through the authenticated atomic collection function.