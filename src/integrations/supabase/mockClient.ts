import type { AuthChangeEvent, Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { Database, Json } from "./types";
import dictionarySample from "../../../data/dictionary/dictionary-dev-sample.json";
import { DEV_BYPASS_USER_ID, isDevAuthBypassEnabled } from "@/lib/dev-auth";

type AnyRow = Record<string, unknown>;

interface MockAuthUser {
  id: string;
  email: string;
  password: string;
  created_at: string;
}

interface MockStore {
  users: MockAuthUser[];
  activeUserId: string | null;
  tables: Record<string, AnyRow[]>;
  avatars: Record<string, string>;
}

const STORAGE_KEY = "dh-mock-db-v1";
const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
const STEP_TYPES = ["listening", "reading", "words", "speaking", "writing"] as const;
const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;

const nowIso = () => new Date().toISOString();
const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

function normalizeWordText(text: string): string {
  return text
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .toLowerCase();
}

function normalizePhraseText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function extractContextSentence(ctx: string, word: string): string {
  const clean = ctx.trim();
  if (!clean) return "";
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const lower = normalizeWordText(word);
  const match = sentences.find((s) => s.toLowerCase().includes(lower));
  return (match ?? sentences[0] ?? clean).trim().slice(0, 500);
}

function seedDictionary(): AnyRow[] {
  const ts = nowIso();
  return dictionarySample.map((item, idx) => ({
    id: `00000000-0000-4000-9000-${String(idx + 1).padStart(12, "0")}`,
    word: item.word,
    normalized_word: normalizeWordText(item.word),
    part_of_speech: item.part_of_speech ?? null,
    simple_english_definition: item.simple_english_definition ?? null,
    pronunciation: null,
    cefr_level: "A2",
    topic: item.topic ?? null,
    difficulty_level: "beginner",
    example_phrase: item.example_phrases?.[0] ?? null,
    example_phrases: item.example_phrases ?? [],
    audio_url: null,
    image_url: null,
    source: item.source ?? "development-sample",
    is_active: true,
    created_at: ts,
    updated_at: ts,
  }));
}

function createInitialStore(): MockStore {
  const ts = nowIso();
  return {
    users: [
      {
        id: DEMO_USER_ID,
        email: "demo@dailyhour.app",
        password: "Password123",
        created_at: ts,
      },
    ],
    activeUserId: null,
    tables: {
      profiles: [
        {
          id: DEMO_USER_ID,
          display_name: "Learner",
          avatar_url: null,
          created_at: ts,
          updated_at: ts,
        },
      ],
      user_settings: [
        {
          id: crypto.randomUUID(),
          user_id: DEMO_USER_ID,
          theme: "dark",
          preferred_language: "en",
          daily_cycles: 1,
          listening_duration: 20,
          reading_duration: 15,
          words_duration: 15,
          speaking_duration: 10,
          writing_duration: 5,
          notifications_enabled: true,
          created_at: ts,
          updated_at: ts,
        },
      ],
      dictionary_words: seedDictionary(),
      sessions: [],
      session_steps: [],
      daily_statistics: [],
      user_words: [],
      phrases: [],
      phrase_reviews: [],
      notes: [],
      listening_days: [],
      listening_progress: [],
      listening_words: [],
      reading_progress: [],
      reading_events: [],
      reading_collections: [],
      speaking_logs: [],
      writing_submissions: [],
      correction_cards: [],
    },
    avatars: {},
  };
}

let memoryStore: MockStore | null = null;

function loadStore(): MockStore {
  let store: MockStore | null = null;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MockStore;
        if (parsed && parsed.tables && Array.isArray(parsed.users)) {
          if (!parsed.tables["dictionary_words"]?.length) {
            parsed.tables["dictionary_words"] = seedDictionary();
          }
          store = parsed;
        }
      }
    } catch {
      // Ignore storage errors and fall back to memory.
    }
  }
  if (!store) {
    if (!memoryStore) memoryStore = createInitialStore();
    store = memoryStore;
  }
  if (isDevAuthBypassEnabled()) {
    ensureUserProfileAndSettings(store, DEV_BYPASS_USER_ID);
  }
  return store;
}

function saveStore(store: MockStore): void {
  memoryStore = store;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors.
    }
  }
}

function getTable(store: MockStore, name: string): AnyRow[] {
  if (!store.tables[name]) store.tables[name] = [];
  return store.tables[name];
}

function toSupabaseUser(u: MockAuthUser): User {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.created_at,
    phone: "",
    confirmed_at: u.created_at,
    last_sign_in_at: nowIso(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [
      {
        id: u.id,
        user_id: u.id,
        identity_data: { email: u.email },
        provider: "email",
        created_at: u.created_at,
        last_sign_in_at: u.created_at,
        updated_at: u.created_at,
        identity_id: u.id,
      },
    ],
    created_at: u.created_at,
    updated_at: u.created_at,
    is_anonymous: false,
  };
}

function toSupabaseSession(u: MockAuthUser): Session {
  const user = toSupabaseUser(u);
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 7;
  return {
    access_token: `mock.${btoa(JSON.stringify({ sub: u.id, email: u.email, exp }))}.sig`,
    refresh_token: `mock-refresh-${u.id}`,
    expires_in: 3600 * 24 * 7,
    expires_at: exp,
    token_type: "bearer",
    user,
  };
}

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;
const authListeners = new Set<AuthListener>();

function emitAuth(event: AuthChangeEvent, session: Session | null) {
  for (const listener of authListeners) {
    try {
      listener(event, session);
    } catch {
      // Ignore listener errors.
    }
  }
}

function currentAuth(store: MockStore): { user: User | null; session: Session | null } {
  if (!store.activeUserId) return { user: null, session: null };
  const found = store.users.find((u) => u.id === store.activeUserId);
  if (!found) return { user: null, session: null };
  const session = toSupabaseSession(found);
  return { user: session.user, session };
}

function effectiveUserId(store: MockStore): string | null {
  return store.activeUserId ?? (isDevAuthBypassEnabled() ? DEV_BYPASS_USER_ID : null);
}

function ensureUserProfileAndSettings(store: MockStore, userId: string) {
  const ts = nowIso();
  const profiles = getTable(store, "profiles");
  if (!profiles.some((p) => p["id"] === userId)) {
    profiles.push({
      id: userId,
      display_name: userId === DEV_BYPASS_USER_ID ? "Dev Learner" : null,
      avatar_url: null,
      created_at: ts,
      updated_at: ts,
    });
  }
  const settings = getTable(store, "user_settings");
  if (!settings.some((s) => s["user_id"] === userId)) {
    settings.push({
      id: crypto.randomUUID(),
      user_id: userId,
      theme: "dark",
      preferred_language: "en",
      daily_cycles: 1,
      listening_duration: 20,
      reading_duration: 15,
      words_duration: 15,
      speaking_duration: 10,
      writing_duration: 5,
      notifications_enabled: true,
      created_at: ts,
      updated_at: ts,
    });
  }
}

type QueryFilter = (row: AnyRow) => boolean;
type QueryOrder = { col: string; ascending: boolean };

class MockQueryBuilder {
  private table: string;
  private mode: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private selectExpr = "*";
  private payload: AnyRow | AnyRow[] | null = null;
  private conflictCols: string[] = [];
  private ignoreDuplicates = false;
  private returnRows = false;
  private filters: QueryFilter[] = [];
  private orders: QueryOrder[] = [];
  private maxRows: number | null = null;
  private rowMode: "many" | "single" | "maybeSingle" = "many";

  constructor(table: string) {
    this.table = table;
  }

  select(columns = "*") {
    if (this.mode === "select") {
      this.selectExpr = columns;
    } else {
      this.returnRows = true;
      this.selectExpr = columns;
    }
    return this;
  }

  insert(values: AnyRow | AnyRow[]) {
    this.mode = "insert";
    this.payload = values;
    return this;
  }

  update(patch: AnyRow) {
    this.mode = "update";
    this.payload = patch;
    return this;
  }

  upsert(values: AnyRow | AnyRow[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.mode = "upsert";
    this.payload = values;
    this.conflictCols = opts?.onConflict ? opts.onConflict.split(",").map((s) => s.trim()) : ["id"];
    this.ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
    return this;
  }

  delete() {
    this.mode = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push((row) => row[col] !== val);
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((row) => String(row[col] ?? "") >= String(val ?? ""));
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push((row) => String(row[col] ?? "") <= String(val ?? ""));
    return this;
  }

  is(col: string, val: unknown) {
    this.filters.push((row) => (row[col] ?? null) === val);
    return this;
  }

  like(col: string, pattern: string) {
    const escaped = pattern
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/%/g, ".*")
      .replace(/_/g, ".");
    const re = new RegExp(`^${escaped}$`, "i");
    this.filters.push((row) => re.test(String(row[col] ?? "")));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  single() {
    this.rowMode = "single";
    return this;
  }

  maybeSingle() {
    this.rowMode = "maybeSingle";
    return this;
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      | ((value: {
          data: unknown;
          error: { message: string } | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private hydrateRelations(store: MockStore, rows: AnyRow[]): AnyRow[] {
    if (this.table === "sessions" && this.selectExpr.includes("session_steps")) {
      const steps = getTable(store, "session_steps");
      return rows.map((s) => ({
        ...s,
        session_steps: steps.filter((st) => st["session_id"] === s["id"]),
      }));
    }
    if (this.table === "phrase_reviews" && this.selectExpr.includes("phrases")) {
      const phrases = getTable(store, "phrases");
      return rows.map((r) => {
        const phrase = phrases.find((p) => p["id"] === r["phrase_id"]);
        return {
          ...r,
          phrases: phrase ? { phrase_text: phrase["phrase_text"] } : null,
        };
      });
    }
    return rows.map((r) => ({ ...r }));
  }

  private defaultRow(store: MockStore, input: AnyRow): AnyRow {
    const ts = nowIso();
    const userId =
      effectiveUserId(store) ?? (input["user_id"] as string | undefined) ?? DEMO_USER_ID;
    const row: AnyRow = {
      id: (input["id"] as string | undefined) ?? crypto.randomUUID(),
      created_at: (input["created_at"] as string | undefined) ?? ts,
      updated_at: ts,
      ...input,
    };
    if (this.table !== "dictionary_words" && this.table !== "profiles" && !row["user_id"]) {
      row["user_id"] = userId;
    }
    if (this.table === "user_words") {
      const word = String(row["word"] ?? "");
      row["normalized_word"] = normalizeWordText(word);
      row["learning_status"] ??= "new";
      row["source"] ??= "manual";
      row["context_text"] ??= "";
      row["example_status"] ??= row["example_phrase"] ? "dictionary" : "needs_example";
      row["first_seen_at"] ??= ts;
    } else if (this.table === "listening_progress") {
      row["notes"] ??= "";
      row["position_seconds"] ??= 0;
      row["completed"] ??= false;
    } else if (this.table === "phrases") {
      row["normalized_phrase"] = normalizePhraseText(String(row["phrase_text"] ?? ""));
      row["learning_status"] ??= "learning";
      row["source_type"] ??= "manual";
    }
    return row;
  }

  private async execute(): Promise<{ data: unknown; error: { message: string } | null }> {
    const store = loadStore();
    const rows = getTable(store, this.table);
    const activeId = effectiveUserId(store);
    const ownerScoped =
      this.table !== "dictionary_words" && this.table !== "profiles" && activeId != null;

    const matches = (row: AnyRow) => {
      if (ownerScoped && row["user_id"] !== activeId) return false;
      if (this.table === "profiles" && activeId != null && row["id"] !== activeId) return false;
      return this.filters.every((fn) => fn(row));
    };

    let resultRows: AnyRow[] = [];

    if (this.mode === "select") {
      resultRows = rows.filter(matches);
      for (let i = this.orders.length - 1; i >= 0; i--) {
        const ord = this.orders[i];
        if (!ord) continue;
        resultRows.sort((a, b) => {
          const av = String(a[ord.col] ?? "");
          const bv = String(b[ord.col] ?? "");
          const cmp = av.localeCompare(bv);
          return ord.ascending ? cmp : -cmp;
        });
      }
      if (this.maxRows !== null) {
        resultRows = resultRows.slice(0, this.maxRows);
      }
      resultRows = this.hydrateRelations(store, resultRows);
    } else if (this.mode === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const inserted = items.map((item) => this.defaultRow(store, item));
      rows.push(...inserted);
      saveStore(store);
      resultRows = this.returnRows ? this.hydrateRelations(store, inserted) : [];
    } else if (this.mode === "update") {
      const patch = (this.payload ?? {}) as AnyRow;
      const ts = nowIso();
      const updated: AnyRow[] = [];
      for (const row of rows) {
        if (matches(row)) {
          Object.assign(row, patch, { updated_at: ts });
          updated.push(row);
        }
      }
      saveStore(store);
      resultRows = this.returnRows ? this.hydrateRelations(store, updated) : [];
    } else if (this.mode === "upsert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const out: AnyRow[] = [];
      for (const rawItem of items) {
        const prepared = this.defaultRow(store, rawItem);
        const existing = rows.find((r) =>
          this.conflictCols.every((col) => r[col] === prepared[col]),
        );
        if (existing) {
          if (!this.ignoreDuplicates) {
            Object.assign(existing, rawItem, { updated_at: nowIso() });
          }
          out.push(existing);
        } else {
          rows.push(prepared);
          out.push(prepared);
        }
      }
      saveStore(store);
      resultRows = this.returnRows ? this.hydrateRelations(store, out) : [];
    } else if (this.mode === "delete") {
      const remaining = rows.filter((r) => !matches(r));
      store.tables[this.table] = remaining;
      saveStore(store);
      resultRows = [];
    }

    if (this.rowMode === "single") {
      if (resultRows.length === 0) {
        return { data: null, error: { message: "Row not found" } };
      }
      return { data: resultRows[0], error: null };
    }
    if (this.rowMode === "maybeSingle") {
      return { data: resultRows[0] ?? null, error: null };
    }
    if (this.mode !== "select" && !this.returnRows) {
      return { data: null, error: null };
    }
    return { data: resultRows, error: null };
  }
}

function recalculateDailyStats(store: MockStore, userId: string, day: string) {
  const sessions = getTable(store, "sessions").filter(
    (s) => s["user_id"] === userId && s["session_date"] === day,
  );
  const steps = getTable(store, "session_steps").filter(
    (st) => st["user_id"] === userId && sessions.some((s) => s["id"] === st["session_id"]),
  );
  const sumStep = (type: string) =>
    steps
      .filter((st) => st["step_type"] === type && st["status"] === "completed")
      .reduce((acc, st) => acc + Number(st["actual_duration_seconds"] ?? 0), 0);

  const listening_seconds = sumStep("listening");
  const reading_seconds = sumStep("reading");
  const words_seconds = sumStep("words");
  const speaking_seconds = sumStep("speaking");
  const writing_seconds = sumStep("writing");
  const total_study_seconds =
    listening_seconds + reading_seconds + words_seconds + speaking_seconds + writing_seconds;
  const completed_cycles = sessions.reduce((acc, s) => {
    const done = steps.filter(
      (st) => st["session_id"] === s["id"] && st["status"] === "completed",
    ).length;
    return acc + Math.floor(done / 5);
  }, 0);

  const stats = getTable(store, "daily_statistics");
  const existing = stats.find((d) => d["user_id"] === userId && d["activity_date"] === day);
  const ts = nowIso();
  if (existing) {
    Object.assign(existing, {
      completed_cycles,
      listening_seconds,
      reading_seconds,
      words_seconds,
      speaking_seconds,
      writing_seconds,
      total_study_seconds,
      xp_earned: Math.round(total_study_seconds / 60) * 10,
      updated_at: ts,
    });
  } else {
    stats.push({
      id: crypto.randomUUID(),
      user_id: userId,
      activity_date: day,
      completed_cycles,
      listening_seconds,
      reading_seconds,
      words_seconds,
      speaking_seconds,
      writing_seconds,
      total_study_seconds,
      xp_earned: Math.round(total_study_seconds / 60) * 10,
      created_at: ts,
      updated_at: ts,
    });
  }
}

function handleRpc(
  store: MockStore,
  fn: string,
  args: Record<string, unknown> = {},
): { data: unknown; error: { message: string } | null } {
  const userId = effectiveUserId(store);
  if (!userId) {
    return { data: null, error: { message: "Authentication required" } };
  }
  const ts = nowIso();
  const today = utcDay();

  switch (fn) {
    case "start_learning_session": {
      const requestId = String(args["_request_id"] ?? crypto.randomUUID());
      const cycles = Number(args["_cycles"] ?? 1);
      const sessions = getTable(store, "sessions");
      const existing = sessions.find(
        (s) =>
          s["user_id"] === userId &&
          (s["request_id"] === requestId ||
            (s["session_date"] === today && s["status"] === "in_progress")),
      );
      if (existing) return { data: existing["id"], error: null };

      const settings = getTable(store, "user_settings").find((s) => s["user_id"] === userId);
      const sessionId = crypto.randomUUID();
      sessions.push({
        id: sessionId,
        user_id: userId,
        session_date: today,
        selected_cycles: cycles,
        status: "in_progress",
        started_at: ts,
        completed_at: null,
        total_actual_seconds: 0,
        request_id: requestId,
        created_at: ts,
        updated_at: ts,
      });

      const steps = getTable(store, "session_steps");
      for (let c = 1; c <= cycles; c++) {
        for (let i = 0; i < STEP_TYPES.length; i++) {
          const stepType = STEP_TYPES[i]!;
          const minutes = Number(
            settings?.[`${stepType}_duration`] ??
              (stepType === "listening"
                ? 20
                : stepType === "reading" || stepType === "words"
                  ? 15
                  : stepType === "speaking"
                    ? 10
                    : 5),
          );
          const isFirst = c === 1 && i === 0;
          steps.push({
            id: crypto.randomUUID(),
            session_id: sessionId,
            user_id: userId,
            cycle_number: c,
            step_type: stepType,
            planned_duration_seconds: minutes * 60,
            actual_duration_seconds: 0,
            status: isFirst ? "in_progress" : "pending",
            started_at: isFirst ? ts : null,
            completed_at: null,
            completion_order: null,
            timer_elapsed_ms: 0,
            timer_started_at: isFirst ? ts : null,
            timer_paused: !isFirst,
            timer_notified_at: null,
            created_at: ts,
            updated_at: ts,
          });
        }
      }
      saveStore(store);
      return { data: sessionId, error: null };
    }

    case "control_learning_timer": {
      const stepId = String(args["_step_id"] ?? "");
      const action = String(args["_action"] ?? "");
      const step = getTable(store, "session_steps").find(
        (st) => st["id"] === stepId && st["user_id"] === userId,
      );
      if (!step) return { data: null, error: { message: "Step not found" } };
      const nowMs = Date.now();
      const startedMs = step["timer_started_at"]
        ? Date.parse(String(step["timer_started_at"]))
        : null;
      const accumulated =
        !step["timer_paused"] && startedMs !== null && Number.isFinite(startedMs)
          ? Number(step["timer_elapsed_ms"] ?? 0) + Math.max(0, nowMs - startedMs)
          : Number(step["timer_elapsed_ms"] ?? 0);

      if (action === "pause") {
        step["timer_elapsed_ms"] = accumulated;
        step["timer_started_at"] = null;
        step["timer_paused"] = true;
      } else if (action === "start" || action === "resume") {
        step["timer_elapsed_ms"] = accumulated;
        step["timer_started_at"] = ts;
        step["timer_paused"] = false;
        step["status"] = step["status"] === "pending" ? "in_progress" : step["status"];
        step["started_at"] ??= ts;
      } else if (action === "notify") {
        step["timer_notified_at"] ??= ts;
      }
      step["updated_at"] = ts;
      saveStore(store);
      return { data: { ...step }, error: null };
    }

    case "complete_learning_step": {
      const stepId = String(args["_step_id"] ?? "");
      const seconds = Number(args["_seconds"] ?? 0);
      const order = Number(args["_order"] ?? 1);
      const steps = getTable(store, "session_steps");
      const step = steps.find((st) => st["id"] === stepId && st["user_id"] === userId);
      if (!step) return { data: null, error: { message: "Step not found" } };

      step["status"] = "completed";
      step["actual_duration_seconds"] = Math.max(0, Math.round(seconds));
      step["completed_at"] = ts;
      step["completion_order"] = order;
      step["timer_paused"] = true;
      step["timer_started_at"] = null;
      step["updated_at"] = ts;

      const session = getTable(store, "sessions").find((s) => s["id"] === step["session_id"]);
      if (session) {
        const sessionSteps = steps
          .filter((st) => st["session_id"] === session["id"])
          .sort(
            (a, b) =>
              Number(a["cycle_number"]) - Number(b["cycle_number"]) ||
              STEP_TYPES.indexOf(a["step_type"] as (typeof STEP_TYPES)[number]) -
                STEP_TYPES.indexOf(b["step_type"] as (typeof STEP_TYPES)[number]),
          );
        session["total_actual_seconds"] = sessionSteps.reduce(
          (acc, st) => acc + Number(st["actual_duration_seconds"] ?? 0),
          0,
        );
        const nextStep = sessionSteps.find((st) => st["status"] !== "completed");
        if (nextStep) {
          nextStep["status"] = "in_progress";
          nextStep["started_at"] ??= ts;
          nextStep["timer_started_at"] = ts;
          nextStep["timer_paused"] = false;
          nextStep["updated_at"] = ts;
        } else {
          session["status"] = "completed";
          session["completed_at"] = ts;
        }
        session["updated_at"] = ts;
        recalculateDailyStats(store, userId, String(session["session_date"]));
      }

      saveStore(store);
      return { data: stepId, error: null };
    }

    case "prepare_listening_day": {
      const date = String(args["_date"] ?? today);
      const samples = args["_samples"] as Json;
      const days = getTable(store, "listening_days");
      let day = days.find((d) => d["user_id"] === userId && d["study_date"] === date);
      if (!day) {
        day = {
          id: crypto.randomUUID(),
          user_id: userId,
          study_date: date,
          clips: samples,
          created_at: ts,
        };
        days.push(day);
        saveStore(store);
      }
      return { data: { ...day }, error: null };
    }

    case "collect_listening_word": {
      const progressId = String(args["_progress_id"] ?? "");
      const rawWord = String(args["_word"] ?? "").trim();
      const context = String(args["_context"] ?? "");
      const progress = getTable(store, "listening_progress").find(
        (p) => p["id"] === progressId && p["user_id"] === userId,
      );
      if (!progress) return { data: null, error: { message: "Listening progress not found" } };

      const normalized = normalizeWordText(rawWord);
      const sentence = extractContextSentence(context, rawWord);
      const userWords = getTable(store, "user_words");
      let uw = userWords.find(
        (w) => w["user_id"] === userId && w["normalized_word"] === normalized,
      );
      let userWordCreated = false;
      if (!uw) {
        userWordCreated = true;
        uw = {
          id: crypto.randomUUID(),
          user_id: userId,
          word: rawWord,
          normalized_word: normalized,
          dictionary_word_id: null,
          source: "listening",
          source_activity: "listening",
          source_session_id: progress["session_id"] ?? null,
          context_text: sentence,
          example_phrase: sentence || null,
          example_status: sentence ? "context" : "needs_example",
          learning_status: "new",
          first_seen_at: ts,
          last_reviewed_at: null,
          created_at: ts,
          updated_at: ts,
        };
        userWords.push(uw);
      }

      const listeningWords = getTable(store, "listening_words");
      let lw = listeningWords.find(
        (item) =>
          item["user_id"] === userId &&
          item["study_date"] === today &&
          item["normalized_word"] === normalized,
      );
      if (!lw) {
        const noteId = crypto.randomUUID();
        getTable(store, "notes").push({
          id: noteId,
          user_id: userId,
          session_id: progress["session_id"] ?? null,
          session_step_id: progress["session_step_id"] ?? null,
          note_type: "word",
          content: rawWord,
          created_at: ts,
          updated_at: ts,
        });
        lw = {
          id: crypto.randomUUID(),
          user_id: userId,
          progress_id: progressId,
          study_date: today,
          word: rawWord,
          normalized_word: normalized,
          sentence_context: sentence,
          note_id: noteId,
          user_word_id: uw["id"],
          user_word_created: userWordCreated,
          created_at: ts,
        };
        listeningWords.push(lw);
      }
      saveStore(store);
      return { data: { ...lw }, error: null };
    }

    case "remove_listening_word": {
      const id = String(args["_id"] ?? "");
      store.tables["listening_words"] = getTable(store, "listening_words").filter(
        (w) => !(w["id"] === id && w["user_id"] === userId),
      );
      saveStore(store);
      return { data: null, error: null };
    }

    case "prepare_reading_step": {
      const stepId = String(args["_step_id"] ?? "");
      const sample = args["_sample"] as Json;
      const step = getTable(store, "session_steps").find(
        (st) => st["id"] === stepId && st["user_id"] === userId,
      );
      const rows = getTable(store, "reading_progress");
      let row = rows.find((r) => r["session_step_id"] === stepId && r["user_id"] === userId);
      if (!row) {
        row = {
          id: crypto.randomUUID(),
          user_id: userId,
          session_id: step?.["session_id"] ?? crypto.randomUUID(),
          session_step_id: stepId,
          passage: sample,
          notes: "",
          reading_ms: 0,
          read_again_attempts: 0,
          completed: false,
          opened_at: ts,
          created_at: ts,
          updated_at: ts,
        };
        rows.push(row);
        saveStore(store);
      }
      return { data: { ...row }, error: null };
    }

    case "save_reading_state": {
      const id = String(args["_id"] ?? "");
      const eventId = String(args["_event_id"] ?? "");
      const deltaMs = Number(args["_delta_ms"] ?? 0);
      const notes = String(args["_notes"] ?? "");
      const review = Boolean(args["_review"]);

      const row = getTable(store, "reading_progress").find(
        (r) => r["id"] === id && r["user_id"] === userId,
      );
      if (!row) return { data: null, error: { message: "Reading progress not found" } };

      const events = getTable(store, "reading_events");
      if (!events.some((e) => e["id"] === eventId && e["user_id"] === userId)) {
        events.push({
          id: eventId,
          user_id: userId,
          progress_id: id,
          event_type: review ? "review" : "tick",
          created_at: ts,
        });
        row["reading_ms"] = Number(row["reading_ms"] ?? 0) + Math.max(0, deltaMs);
        if (review) {
          row["read_again_attempts"] = Number(row["read_again_attempts"] ?? 0) + 1;
        }
      }
      row["notes"] = notes;
      row["updated_at"] = ts;
      saveStore(store);
      return { data: { ...row }, error: null };
    }

    case "collect_reading_item": {
      const progressId = String(args["_progress_id"] ?? "");
      const kind = String(args["_kind"] ?? "word");
      const text = String(args["_text"] ?? "").trim();
      const context = String(args["_context"] ?? "");
      const targetWordArg = args["_target_word"] ? String(args["_target_word"]) : null;
      const progress = getTable(store, "reading_progress").find(
        (r) => r["id"] === progressId && r["user_id"] === userId,
      );
      if (!progress) return { data: null, error: { message: "Reading progress not found" } };

      const normalized = kind === "word" ? normalizeWordText(text) : normalizePhraseText(text);
      const sentence = extractContextSentence(context, text);
      let targetWordId: string | null = targetWordArg;
      let phraseId: string | null = null;

      if (kind === "word") {
        const words = getTable(store, "user_words");
        let uw = words.find((w) => w["user_id"] === userId && w["normalized_word"] === normalized);
        if (!uw) {
          uw = {
            id: crypto.randomUUID(),
            user_id: userId,
            word: text,
            normalized_word: normalized,
            dictionary_word_id: null,
            source: "reading",
            source_activity: "reading",
            source_session_id: progress["session_id"] ?? null,
            context_text: sentence,
            example_phrase: sentence || null,
            example_status: sentence ? "context" : "needs_example",
            learning_status: "new",
            first_seen_at: ts,
            last_reviewed_at: null,
            created_at: ts,
            updated_at: ts,
          };
          words.push(uw);
        }
        targetWordId = String(uw["id"]);
      } else {
        const phrases = getTable(store, "phrases");
        let ph = phrases.find(
          (p) => p["user_id"] === userId && p["normalized_phrase"] === normalized,
        );
        if (!ph) {
          ph = {
            id: crypto.randomUUID(),
            user_id: userId,
            phrase_text: text,
            normalized_phrase: normalized,
            target_word_id: targetWordId,
            learning_status: "learning",
            source_type: "reading",
            source_id: progressId,
            next_review_at: ts,
            last_reviewed_at: null,
            mastered_at: null,
            audio_url: null,
            created_at: ts,
            updated_at: ts,
          };
          phrases.push(ph);
          getTable(store, "phrase_reviews").push({
            id: crypto.randomUUID(),
            user_id: userId,
            phrase_id: ph["id"],
            review_stage: 1,
            scheduled_at: ts,
            reviewed_at: null,
            result: null,
            attempt_count: 0,
            created_at: ts,
          });
        }
        phraseId = String(ph["id"]);
      }

      const collections = getTable(store, "reading_collections");
      let item = collections.find(
        (c) =>
          c["user_id"] === userId &&
          c["study_date"] === today &&
          c["kind"] === kind &&
          c["normalized_text"] === normalized,
      );
      if (!item) {
        item = {
          id: crypto.randomUUID(),
          user_id: userId,
          progress_id: progressId,
          study_date: today,
          kind,
          exact_text: text,
          normalized_text: normalized,
          sentence_context: sentence,
          note_id: null,
          phrase_id: phraseId,
          target_word_id: targetWordId,
          created_at: ts,
        };
        collections.push(item);
      }
      saveStore(store);
      return { data: { ...item }, error: null };
    }

    case "collect_word_note": {
      const rawWord = String(args["_word"] ?? "").trim();
      const context = String(args["_context"] ?? "").trim();
      const activity = String(args["_activity"] ?? "manual");
      const stepId = args["_step_id"] ? String(args["_step_id"]) : null;
      const normalized = normalizeWordText(rawWord);
      const step = stepId
        ? getTable(store, "session_steps").find((s) => s["id"] === stepId)
        : undefined;

      const words = getTable(store, "user_words");
      let existing = words.find(
        (w) => w["user_id"] === userId && w["normalized_word"] === normalized,
      );
      if (existing) {
        return {
          data: {
            id: existing["id"],
            word: existing["word"],
            created: false,
            duplicate: true,
            known: existing["learning_status"] === "known",
            example_status: existing["example_status"],
          },
          error: null,
        };
      }

      const dictEntry = getTable(store, "dictionary_words").find(
        (d) => d["normalized_word"] === normalized,
      );
      const sentence = context ? extractContextSentence(context, rawWord) : "";
      const examplePhrase = sentence || (dictEntry?.["example_phrase"] as string | null) || null;
      const exampleStatus = sentence
        ? "context"
        : dictEntry?.["example_phrase"]
          ? "dictionary"
          : "needs_example";

      existing = {
        id: crypto.randomUUID(),
        user_id: userId,
        word: rawWord,
        normalized_word: normalized,
        dictionary_word_id: dictEntry?.["id"] ?? null,
        source: activity,
        source_activity: activity,
        source_session_id: step?.["session_id"] ?? null,
        context_text: sentence,
        example_phrase: examplePhrase,
        example_status: exampleStatus,
        learning_status: "new",
        first_seen_at: ts,
        last_reviewed_at: null,
        created_at: ts,
        updated_at: ts,
      };
      words.push(existing);
      saveStore(store);
      return {
        data: {
          id: existing["id"],
          word: existing["word"],
          created: true,
          duplicate: false,
          known: false,
          example_status: existing["example_status"],
        },
        error: null,
      };
    }

    case "edit_user_word": {
      const id = String(args["_id"] ?? "");
      const row = getTable(store, "user_words").find(
        (w) => w["id"] === id && w["user_id"] === userId,
      );
      if (!row) return { data: null, error: { message: "Word not found" } };
      if (typeof args["_word"] === "string") {
        row["word"] = args["_word"].trim();
        row["normalized_word"] = normalizeWordText(args["_word"]);
      }
      if (typeof args["_example"] === "string") {
        row["example_phrase"] = args["_example"].trim() || null;
        row["example_status"] = row["example_phrase"]
          ? String(args["_example_source"] ?? "manual")
          : "needs_example";
      }
      row["updated_at"] = ts;
      saveStore(store);
      return { data: { ...row }, error: null };
    }

    case "remove_user_word": {
      const id = String(args["_id"] ?? "");
      store.tables["user_words"] = getTable(store, "user_words").filter(
        (w) => !(w["id"] === id && w["user_id"] === userId),
      );
      saveStore(store);
      return { data: null, error: null };
    }

    case "save_general_note": {
      const stepId = String(args["_step_id"] ?? "");
      const content = String(args["_content"] ?? "");
      const notes = getTable(store, "notes");
      const idx = notes.findIndex(
        (n) =>
          n["user_id"] === userId &&
          n["session_step_id"] === stepId &&
          n["note_type"] === "general",
      );
      if (!content.trim()) {
        if (idx >= 0) notes.splice(idx, 1);
        saveStore(store);
        return { data: null, error: null };
      }
      const step = getTable(store, "session_steps").find((s) => s["id"] === stepId);
      if (idx >= 0) {
        const existing = notes[idx]!;
        existing["content"] = content;
        existing["updated_at"] = ts;
        saveStore(store);
        return { data: { ...existing }, error: null };
      }
      const created = {
        id: crypto.randomUUID(),
        user_id: userId,
        session_id: step?.["session_id"] ?? null,
        session_step_id: stepId,
        note_type: "general",
        content,
        created_at: ts,
        updated_at: ts,
      };
      notes.push(created);
      saveStore(store);
      return { data: { ...created }, error: null };
    }

    case "save_learning_phrase": {
      const text = String(args["_text"] ?? "").trim();
      const targetWord = args["_target_word"] ? String(args["_target_word"]) : null;
      const normalized = normalizePhraseText(text);
      const phrases = getTable(store, "phrases");
      let ph = phrases.find(
        (p) => p["user_id"] === userId && p["normalized_phrase"] === normalized,
      );
      if (!ph) {
        ph = {
          id: crypto.randomUUID(),
          user_id: userId,
          phrase_text: text,
          normalized_phrase: normalized,
          target_word_id: targetWord,
          learning_status: "learning",
          source_type: "manual",
          source_id: null,
          next_review_at: ts,
          last_reviewed_at: null,
          mastered_at: null,
          audio_url: null,
          created_at: ts,
          updated_at: ts,
        };
        phrases.push(ph);
        getTable(store, "phrase_reviews").push({
          id: crypto.randomUUID(),
          user_id: userId,
          phrase_id: ph["id"],
          review_stage: 1,
          scheduled_at: ts,
          reviewed_at: null,
          result: null,
          attempt_count: 0,
          created_at: ts,
        });
        saveStore(store);
      }
      return { data: ph["id"], error: null };
    }

    case "record_phrase_review": {
      const reviewId = String(args["_review_id"] ?? "");
      const result = String(args["_result"] ?? "remembered");
      const reviews = getTable(store, "phrase_reviews");
      const review = reviews.find((r) => r["id"] === reviewId && r["user_id"] === userId);
      if (!review) return { data: null, error: { message: "Review not found" } };

      review["result"] = result;
      review["reviewed_at"] = ts;
      review["attempt_count"] = Number(review["attempt_count"] ?? 0) + 1;

      const phrase = getTable(store, "phrases").find((p) => p["id"] === review["phrase_id"]);
      if (phrase) {
        phrase["last_reviewed_at"] = ts;
        phrase["updated_at"] = ts;
        const currentStage = Number(review["review_stage"] ?? 1);
        if (result === "remembered") {
          const nextStage = currentStage + 1;
          if (nextStage > REVIEW_INTERVAL_DAYS.length) {
            phrase["learning_status"] = "mastered";
            phrase["mastered_at"] = ts;
            phrase["next_review_at"] = null;
          } else {
            const days = REVIEW_INTERVAL_DAYS[nextStage - 1] ?? 14;
            const nextDate = new Date(Date.now() + days * 86400000).toISOString();
            phrase["next_review_at"] = nextDate;
            reviews.push({
              id: crypto.randomUUID(),
              user_id: userId,
              phrase_id: phrase["id"],
              review_stage: nextStage,
              scheduled_at: nextDate,
              reviewed_at: null,
              result: null,
              attempt_count: 0,
              created_at: ts,
            });
          }
        } else if (result === "forgot") {
          const nextDate = new Date(Date.now() + 86400000).toISOString();
          phrase["next_review_at"] = nextDate;
          reviews.push({
            id: crypto.randomUUID(),
            user_id: userId,
            phrase_id: phrase["id"],
            review_stage: 1,
            scheduled_at: nextDate,
            reviewed_at: null,
            result: null,
            attempt_count: 0,
            created_at: ts,
          });
        }
      }
      saveStore(store);
      return { data: reviewId, error: null };
    }

    default:
      return { data: null, error: null };
  }
}

export function createMockSupabaseClient(): SupabaseClient<Database> {
  const client = {
    auth: {
      async getUser() {
        const store = loadStore();
        return { data: { user: currentAuth(store).user }, error: null };
      },
      async getSession() {
        const store = loadStore();
        return { data: { session: currentAuth(store).session }, error: null };
      },
      onAuthStateChange(callback: AuthListener) {
        authListeners.add(callback);
        queueMicrotask(() => {
          const store = loadStore();
          callback("INITIAL_SESSION", currentAuth(store).session);
        });
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners.delete(callback);
              },
            },
          },
        };
      },
      async signUp({ email, password }: { email: string; password: string }) {
        const store = loadStore();
        const normalized = email.trim().toLowerCase();
        const existing = store.users.find((u) => u.email.toLowerCase() === normalized);
        if (existing) {
          return {
            data: { user: { ...toSupabaseUser(existing), identities: [] }, session: null },
            error: null,
          };
        }
        const newUser: MockAuthUser = {
          id: crypto.randomUUID(),
          email: normalized,
          password,
          created_at: nowIso(),
        };
        store.users.push(newUser);
        store.activeUserId = newUser.id;
        ensureUserProfileAndSettings(store, newUser.id);
        saveStore(store);
        const session = toSupabaseSession(newUser);
        emitAuth("SIGNED_IN", session);
        return { data: { user: session.user, session }, error: null };
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const store = loadStore();
        const normalized = email.trim().toLowerCase();
        const existing = store.users.find((u) => u.email.toLowerCase() === normalized);
        if (!existing || existing.password !== password) {
          return {
            data: { user: null, session: null },
            error: { message: "Invalid login credentials" },
          };
        }
        store.activeUserId = existing.id;
        ensureUserProfileAndSettings(store, existing.id);
        saveStore(store);
        const session = toSupabaseSession(existing);
        emitAuth("SIGNED_IN", session);
        return { data: { user: session.user, session }, error: null };
      },
      async resetPasswordForEmail() {
        return { data: {}, error: null };
      },
      async updateUser({ password }: { password?: string }) {
        const store = loadStore();
        const active = store.users.find((u) => u.id === store.activeUserId);
        if (!active) {
          return { data: { user: null }, error: { message: "Session missing" } };
        }
        if (password) active.password = password;
        saveStore(store);
        const session = toSupabaseSession(active);
        emitAuth("USER_UPDATED", session);
        return { data: { user: session.user }, error: null };
      },
      async signOut() {
        const store = loadStore();
        store.activeUserId = null;
        saveStore(store);
        emitAuth("SIGNED_OUT", null);
        return { error: null };
      },
      async getClaims(token?: string) {
        const store = loadStore();
        const activeId = store.activeUserId ?? (token ? DEMO_USER_ID : null);
        if (!activeId) return { data: null, error: { message: "Invalid token" } };
        return { data: { claims: { sub: activeId } }, error: null };
      },
    },
    from(table: string) {
      return new MockQueryBuilder(table);
    },
    async rpc(fn: string, args?: Record<string, unknown>) {
      const store = loadStore();
      return handleRpc(store, fn, args);
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string, file: File) {
            const store = loadStore();
            const url =
              typeof FileReader !== "undefined"
                ? await new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () =>
                      resolve(typeof reader.result === "string" ? reader.result : "");
                    reader.onerror = () => resolve("");
                    reader.readAsDataURL(file);
                  })
                : "";
            if (url) store.avatars[path] = url;
            saveStore(store);
            return { data: { path }, error: null };
          },
          async createSignedUrl(path: string) {
            const store = loadStore();
            return { data: { signedUrl: store.avatars[path] ?? null }, error: null };
          },
        };
      },
    },
  };

  return client as unknown as SupabaseClient<Database>;
}
