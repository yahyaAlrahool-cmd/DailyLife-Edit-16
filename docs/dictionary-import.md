# Dictionary import (shared English dictionary)

The real ~800-word dictionary file has **not** been supplied yet. Until it is, the dictionary holds only the optional
development sample in `data/dictionary/` (12 entries, `source = development-sample`). It is a test fixture, not the verified dictionary.

## File format (CSV with a header row, or a JSON list)
| column | required | rules |
|---|---|---|
| `word` | **yes** | 1–200 chars, must contain an English letter. Spaces collapsed, punctuation at both ends trimmed. |
| `part_of_speech` | no | `noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, numeral, modal verb, auxiliary verb, phrasal verb, phrase, idiom, expression, other` (case and `_`/`-` are normalized) |
| `simple_english_definition` | no | ≤ 1000 chars |
| `cefr_level` | no | `A1 A2 B1 B2 C1 C2` |
| `pronunciation` | no | text or phonetic transcription, ≤ 100 chars |
| `topic` | no | category, ≤ 100 chars |
| `difficulty_level` | no | optional free label, ≤ 50 chars |
| `example_phrases` | no | one or more natural phrases. CSV: separate with ` | `. JSON: a list. ≤ 10, each ≤ 500 chars. (`example_phrase` with a single phrase is also accepted.) |
| `audio_url`, `image_url` | no | start with `http://`, `https://` or `/` |
| `source` | no | label of the dataset (default `import`) |
| `is_active` | no | `true`/`false` (default `true`); inactive entries are hidden from learners |

Unknown columns are ignored with a warning. **Duplicates** = same lower-cased word + same part of speech (so "plan" noun and "plan" verb are both kept).

## Steps (the database is never touched until step 4)
1. Put your file anywhere, e.g. `words.csv`.
2. In the project folder run: `node scripts/dictionary-import.mjs words.csv`
   (add `--mode update_existing` only when you deliberately want to fill in fields of entries that already exist).
3. Read the summary (valid / skipped / failed with a message per failed record). Fix failures and run it again if needed.
   It writes a folder `dictionary-import-output/` with `dictionary-import-DRY-RUN.sql` and `dictionary-import-APPLY.sql`.
4. Supabase → SQL Editor: paste **DRY-RUN.sql**, Run. The database validates again and reports `inserted / updated / skipped / failed` without writing.
5. If the numbers are right, paste **APPLY.sql** and Run. Valid records are imported even if others failed; existing entries are never overwritten in the default mode.
   Up to 5000 records per run.

## Who may import
Only the SQL Editor / service role, or a signed-in user whose account has the admin flag. To make your account an admin run once, then sign in again:
`update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"admin"}' where email = 'you@example.com';`
Learners can only read active entries.
