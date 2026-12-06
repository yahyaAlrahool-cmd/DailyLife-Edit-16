// Live, read-only configuration checks. Mutation tests require two confirmed accounts.
// Run explicitly with DAILY_HOUR_LIVE_SECURITY=1; never prints account data or credentials.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

function rows(sql: string): Record<string, unknown>[] {
  const result = JSON.parse(execFileSync("lovable", ["supabase", "query", sql, "--json"], { encoding: "utf8" }));
  return result.rows;
}
const tables = ["profiles", "user_settings", "sessions", "session_steps", "notes", "user_words", "phrases", "phrase_reviews", "speaking_logs", "writing_submissions", "correction_cards", "daily_statistics", "listening_days", "listening_progress", "listening_words", "reading_progress", "reading_events", "reading_collections"];
describe.skipIf(process.env["DAILY_HOUR_LIVE_SECURITY"] !== "1")("Live database security configuration", () => {
  it("enables RLS on every private table", () => {
    const result = rows("select relname, relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'");
    for (const name of tables) expect(result.find((r) => r["relname"] === name)?.["relrowsecurity"]).toBe(true);
  });
  it("scopes reads, inserts, updates and deletes to the owner", () => {
    const policies = rows("select tablename,cmd,qual,with_check from pg_policies where schemaname='public'");
    for (const table of tables) {
      const own = policies.filter((p) => p["tablename"] === table);
      expect(own.length).toBeGreaterThan(0);
      for (const policy of own) {
        if (policy["cmd"] !== "INSERT") expect(String(policy["qual"])).toContain("auth.uid()");
        if (["ALL", "INSERT", "UPDATE"].includes(String(policy["cmd"]))) expect(String(policy["with_check"])).toContain("auth.uid()");
      }
    }
  });
  it("prevents ordinary users from changing dictionary content and derived statistics", () => {
    const grants = rows("select c.relname, has_table_privilege('authenticated',c.oid,'INSERT') as insert_allowed, has_table_privilege('authenticated',c.oid,'UPDATE') as update_allowed, has_table_privilege('authenticated',c.oid,'DELETE') as delete_allowed from pg_class c where c.relnamespace='public'::regnamespace and c.relname in ('dictionary_words','daily_statistics')");
    expect(grants).toHaveLength(2);
    for (const grant of grants) {
      expect(grant["insert_allowed"]).toBe(false); expect(grant["update_allowed"]).toBe(false); expect(grant["delete_allowed"]).toBe(false);
    }
  });
  it("requires matching ownership for related sessions and phrase reviews", () => {
    const constraints = rows("select conname,pg_get_constraintdef(oid) as definition from pg_constraint where connamespace='public'::regnamespace and contype='f'");
    for (const name of ["session_steps_session_id_user_id_fkey", "phrase_reviews_phrase_id_user_id_fkey", "notes_session_id_user_id_fkey", "notes_session_step_id_user_id_fkey", "speaking_logs_session_id_user_id_fkey", "writing_submissions_session_id_user_id_fkey"]) {
      expect(String(constraints.find((c) => c["conname"] === name)?.["definition"])).toContain("user_id");
    }
  });
  it("validates corrections, vocabulary and session-step relationships on both insert and update", () => {
    const triggers = rows("select tgname,pg_get_triggerdef(oid) as definition from pg_trigger where not tgisinternal");
    for (const name of ["correction_cards_validate", "phrases_validate_relationship", "notes_validate_relationship", "speaking_validate_relationship", "writing_validate_relationship"]) {
      expect(String(triggers.find((t) => t["tgname"] === name)?.["definition"])).toContain("INSERT OR UPDATE");
    }
  });
  it("automatically creates a private profile and settings after signup", () => {
    const triggers = rows("select tgname,pg_get_triggerdef(oid) as definition from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal");
    expect(String(triggers.find((t) => t["tgname"] === "daily_hour_create_profile")?.["definition"])).toContain("AFTER INSERT ON auth.users");
  });
  it('allows only one active session per owner and UTC study date',()=>{
    const indexes=rows("select indexname,indexdef from pg_indexes where schemaname='public' and indexname='sessions_one_active_per_day'");
    expect(indexes).toHaveLength(1);expect(String(indexes[0]?.['indexdef'])).toContain('UNIQUE');expect(String(indexes[0]?.['indexdef'])).toContain('(user_id, session_date)');expect(String(indexes[0]?.['indexdef'])).toContain('in_progress');
  });
  it('prevents duplicate running timers and invalid accumulated time',()=>{
    const constraints=rows("select conname,pg_get_constraintdef(oid) as definition from pg_constraint where connamespace='public'::regnamespace and conname='session_steps_timer_elapsed_nonnegative'");
    expect(constraints).toHaveLength(1);expect(String(constraints[0]?.['definition'])).toContain('timer_elapsed_ms >= 0');
    const indexes=rows("select indexdef from pg_indexes where schemaname='public' and indexname='session_steps_one_running_timer'");expect(indexes).toHaveLength(1);expect(String(indexes[0]?.['indexdef'])).toContain('UNIQUE');
  });
  it('requires owner-scoped authentication for timer controls',()=>{
    const permissions=rows("select prosecdef,has_function_privilege('anon',oid,'EXECUTE') as anon,has_function_privilege('authenticated',oid,'EXECUTE') as authenticated from pg_proc where pronamespace='public'::regnamespace and proname='control_learning_timer'");
    expect(permissions).toHaveLength(1);expect(permissions[0]?.['prosecdef']).toBe(false);expect(permissions[0]?.['anon']).toBe(false);expect(permissions[0]?.['authenticated']).toBe(true);
  });
  it('defaults Listening to twenty minutes',()=>{
    const defaults=rows("select column_default from information_schema.columns where table_schema='public' and table_name='user_settings' and column_name='listening_duration'");
    expect(defaults[0]?.['column_default']).toBe('20');
  });
  it('prevents duplicate Listening words within the same owner and study date',()=>{
    const constraints=rows("select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.listening_words'::regclass and contype='u'");
    expect(constraints.map(c=>c['definition'])).toContain('UNIQUE (user_id, study_date, normalized_word)');
  });
  it('uses authenticated invoker functions for daily clips and collected words',()=>{
    const functions=rows("select proname,prosecdef,has_function_privilege('anon',oid,'EXECUTE') as anon,has_function_privilege('authenticated',oid,'EXECUTE') as authenticated from pg_proc where pronamespace='public'::regnamespace and proname in ('prepare_listening_day','collect_listening_word','remove_listening_word')");
    expect(functions).toHaveLength(3);for(const fn of functions){expect(fn['prosecdef']).toBe(false);expect(fn['anon']).toBe(false);expect(fn['authenticated']).toBe(true);}
  });
  it('uses authenticated invoker Reading functions and owner-bound provenance',()=>{
    const functions=rows("select proname,prosecdef,has_function_privilege('anon',oid,'EXECUTE') as anon,has_function_privilege('authenticated',oid,'EXECUTE') as authenticated from pg_proc where pronamespace='public'::regnamespace and proname in ('prepare_reading_step','save_reading_state','collect_reading_item')");
    expect(functions).toHaveLength(3);for(const fn of functions){expect(fn['prosecdef']).toBe(false);expect(fn['anon']).toBe(false);expect(fn['authenticated']).toBe(true);}
    const constraints=rows("select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid='public.reading_collections'::regclass");
    expect(constraints.map(c=>c['definition'])).toContain('UNIQUE (user_id, study_date, kind, normalized_text)');
    expect(constraints.map(c=>c['definition'])).toContain('FOREIGN KEY (progress_id, user_id) REFERENCES reading_progress(id, user_id) ON DELETE CASCADE');
  });
});