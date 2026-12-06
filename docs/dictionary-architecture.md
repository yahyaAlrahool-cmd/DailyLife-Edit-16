# Dictionary data architecture (migration 0004)

| Layer | Table | Who can read | Who can write |
|---|---|---|---|
| Shared dictionary | `dictionary_words` | signed-in learners (active entries only); admins see all | only the import function (admin / service role / SQL Editor) |
| Personal vocabulary | `user_words` (`dictionary_word_id` link, `learning_status`, `last_reviewed_at`, source, context, example) | its owner only | its owner only (RLS) |
| Review history | `phrase_reviews` (phrases) | its owner only | its owner only |

* A learner's status lives on `user_words`; no learner role has INSERT/UPDATE/DELETE on `dictionary_words`.
* Removing a personal word never deletes the catalogue entry; deleting a catalogue entry (not done by the app) only clears the link (`ON DELETE SET NULL`). Entries are retired with `is_active = false`.
* Existing tables were reused; **no new tables**. Added to `dictionary_words`: `cefr_level, topic, example_phrases[] (example_phrase stays = first example), is_active, updated_at`, plus checks, and uniqueness on word + part of speech.
* Indexes: unique (word, part of speech); prefix search `text_pattern_ops` on `normalized_word`; topic and CEFR filters; `user_words(dictionary_word_id)`.
* Word-level review history does not exist yet: words only keep `learning_status` and `last_reviewed_at`. A word review log belongs with the review feature, not here.
* Verify with `docs/dictionary-verify.sql`.
