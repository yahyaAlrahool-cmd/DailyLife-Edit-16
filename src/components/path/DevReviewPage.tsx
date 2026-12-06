import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Check, CheckCircle2, Download, FileText, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import "@/content/a2";
import "@/content/b1";
import "@/content/b2";
import {
  approveAllInStage,
  buildReviewReportJson,
  buildReviewReportMarkdown,
  computePromptCounts,
  extractReviewItems,
  getAllReviewableStageContents,
  getStageReviewStatus,
  loadReviewStore,
  runItemAutoChecks,
  setReviewDecision,
  validateTutorGeneratedOutput,
  type ReviewStatus,
  type ReviewStore,
} from "@/lib/path/content-review";

function triggerDownload(filename: string, content: string, mime: string) {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const CHECK_LABELS: ReadonlyArray<readonly [keyof ReturnType<typeof runItemAutoChecks>, string]> = [
  ["exactlyOneCorrectOption", "1 correct option"],
  ["noDuplicateOptions", "No duplicate options"],
  ["answerInOptions", "Answer in options"],
  ["notDuplicatedElsewhere", "Unique prompt"],
  ["sentenceLengthOk", "<= 12 words"],
  ["arabicHintNull", "arabicHint null"],
];

export function DevReviewPage() {
  const [store, setStore] = useState<ReviewStore>(() => loadReviewStore());
  const [levelFilter, setLevelFilter] = useState<"ALL" | "A1" | "A2" | "B1" | "B2">("ALL");
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | ReviewStatus | "FAILED_CHECKS">("ALL");
  const [tutorJsonSample, setTutorJsonSample] = useState(
    '{"replyText":"Keep sentences concise.","followUpQuestion":"Try one example?","suggestedWords":["schedule"],"cards":[]}',
  );

  const stages = useMemo(() => getAllReviewableStageContents(), []);
  const allItems = useMemo(() => extractReviewItems(stages), [stages]);
  const promptCounts = useMemo(() => computePromptCounts(allItems), [allItems]);
  const tutorValidation = useMemo(() => {
    try {
      return validateTutorGeneratedOutput(JSON.parse(tutorJsonSample));
    } catch {
      return {
        ok: false,
        detectedKind: "unknown" as const,
        failures: ["Invalid JSON syntax."],
      };
    }
  }, [tutorJsonSample]);

  if (!import.meta.env.DEV) {
    return (
      <section className="dh-simple-card mx-auto my-8 max-w-xl space-y-4 p-6">
        <h1 className="text-xl font-semibold text-[#f4f1f0]">Content Review Tool unavailable</h1>
        <p className="text-sm text-[#a8a2a3]">
          The /dev/review tool is strictly available in development mode.
        </p>
        <Link to="/learn" className="dh-simple-btn dh-simple-btn-primary text-sm">
          Back to Learn
        </Link>
      </section>
    );
  }

  const enriched = allItems.map((item) => {
    const decision = store.items[item.itemKey] ?? {
      status: "pending" as ReviewStatus,
      note: "",
      updatedAt: "",
    };
    const checks = runItemAutoChecks(item, allItems, promptCounts);
    return { item, decision, checks };
  });

  const filteredStages = stages.filter((s) => {
    if (levelFilter !== "ALL" && !s.id.startsWith(`${levelFilter}-`)) return false;
    if (stageFilter !== "ALL" && s.id !== stageFilter) return false;
    return true;
  });

  function handleDecision(itemKey: string, status: ReviewStatus, note: string) {
    setStore(setReviewDecision(itemKey, status, note));
  }

  function handleApproveAll(stageId: string) {
    setStore(approveAllInStage(stageId, allItems));
  }

  function handleExportJson() {
    const json = buildReviewReportJson(allItems, store);
    triggerDownload("review-report.json", JSON.stringify(json, null, 2), "application/json");
  }

  function handleExportMd() {
    const md = buildReviewReportMarkdown(allItems, store);
    triggerDownload("review-report.md", md, "text/markdown");
  }

  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#2b2728] pb-5">
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase text-[#2fd37a]">
            DEV ONLY · Local Content Review (dh-content-review-v1)
          </p>
          <h1 className="text-3xl font-extrabold text-[#f4f1f0]">Content Review Tool</h1>
          <p className="max-w-xl text-sm text-[#a8a2a3]">
            Review grammar quizzes, listening/reading MCQs, and stage test sets A &amp; B. Status
            stays in localStorage only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportJson}
            className="min-h-9 gap-1.5 text-xs"
          >
            <Download className="size-3.5" aria-hidden="true" />
            Export review-report.json
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportMd}
            className="min-h-9 gap-1.5 text-xs"
          >
            <FileText className="size-3.5" aria-hidden="true" />
            Export review-report.md
          </Button>
          <Link to="/learn" className="dh-simple-btn dh-simple-btn-surface min-h-9 px-3 text-xs">
            Back to Learn
          </Link>
        </div>
      </header>

      <section className="surface-card flex flex-wrap items-center gap-3 p-4">
        <label className="flex items-center gap-2 text-xs font-medium">
          <span>Level</span>
          <select
            aria-label="Filter by level"
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value as typeof levelFilter);
              setStageFilter("ALL");
            }}
            className="field min-h-9 w-28 py-1 text-xs"
          >
            <option value="ALL">All (32)</option>
            <option value="A1">A1</option>
            <option value="A2">A2</option>
            <option value="B1">B1</option>
            <option value="B2">B2</option>
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs font-medium">
          <span>Stage</span>
          <select
            aria-label="Filter by stage"
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="field min-h-9 w-44 py-1 text-xs"
          >
            <option value="ALL">All stages ({stages.length})</option>
            {stages
              .filter((s) => levelFilter === "ALL" || s.id.startsWith(`${levelFilter}-`))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.title}
                </option>
              ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs font-medium">
          <span>Status</span>
          <select
            aria-label="Filter by review status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="field min-h-9 w-44 py-1 text-xs"
          >
            <option value="ALL">All items ({allItems.length})</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="needs_fix">Needs fix</option>
            <option value="rejected">Rejected</option>
            <option value="FAILED_CHECKS">Failed auto-checks</option>
          </select>
        </label>
      </section>

      <section className="surface-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-semibold uppercase text-[#2fd37a]">
              Tutor AI Output Safety &amp; Schema Validator
            </p>
            <p className="text-xs text-muted-foreground">
              Checks chat, whiteboard, writing correction, or speaking JSON for structure and
              secret/PII safety.
            </p>
          </div>
          <span
            className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
              tutorValidation.ok
                ? "bg-primary-soft text-brand-text"
                : "bg-destructive/15 text-destructive"
            }`}
          >
            {tutorValidation.ok
              ? `Valid (${tutorValidation.detectedKind})`
              : `Invalid (${tutorValidation.detectedKind})`}
          </span>
        </div>
        <textarea
          rows={2}
          aria-label="Tutor JSON sample to validate"
          value={tutorJsonSample}
          onChange={(e) => setTutorJsonSample(e.target.value)}
          className="field font-mono text-xs"
        />
        {tutorValidation.failures.length > 0 && (
          <ul className="space-y-1 text-xs text-destructive">
            {tutorValidation.failures.map((f, idx) => (
              <li key={idx}>• {f}</li>
            ))}
          </ul>
        )}
      </section>

      {filteredStages.map((stage) => {
        const stageStatus = getStageReviewStatus(stage.id, store, allItems);
        const stageItems = enriched.filter((entry) => entry.item.stageId === stage.id);
        const approvedCount = stageItems.filter((e) => e.decision.status === "approved").length;
        const visibleItems = stageItems.filter((entry) => {
          if (statusFilter === "ALL") return true;
          if (statusFilter === "FAILED_CHECKS") return !entry.checks.allPassed;
          return entry.decision.status === statusFilter;
        });

        return (
          <section key={stage.id} className="surface-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">
                  {stage.id} · {stage.title}
                </h2>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                    stageStatus === "approved"
                      ? "bg-primary-soft text-brand-text"
                      : "border border-border bg-surface text-muted-foreground"
                  }`}
                >
                  {stageStatus}
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {approvedCount}/{stageItems.length} approved
                </span>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleApproveAll(stage.id)}
                className="min-h-9 gap-1.5 text-xs"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Approve all
              </Button>
            </div>

            {visibleItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No items match the selected filter in {stage.id}.
              </p>
            ) : (
              <div className="space-y-4">
                {visibleItems.map(({ item, decision, checks }) => (
                  <article
                    key={item.itemKey}
                    className="space-y-3 rounded-lg border bg-surface/60 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {item.areaLabel} · {item.questionId}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          decision.status === "approved"
                            ? "bg-primary-soft text-brand-text"
                            : decision.status === "needs_fix"
                              ? "border border-primary/50 text-foreground"
                              : decision.status === "rejected"
                                ? "bg-destructive/15 text-destructive"
                                : "bg-background text-muted-foreground"
                        }`}
                      >
                        {decision.status.replace("_", " ")}
                      </span>
                    </div>

                    <p className="text-sm font-semibold">{item.prompt}</p>

                    <ul className="grid gap-1.5 sm:grid-cols-2">
                      {item.options.map((opt, idx) => {
                        const isCorrect = opt === item.correctAnswer;
                        return (
                          <li
                            key={`${item.itemKey}-opt-${idx}`}
                            className={`rounded border px-3 py-1.5 text-xs ${
                              isCorrect
                                ? "border-primary bg-primary-soft font-semibold text-foreground"
                                : "border-border bg-background text-muted-foreground"
                            }`}
                          >
                            {isCorrect ? "✓ Correct: " : "Distractor: "}
                            {opt}
                          </li>
                        );
                      })}
                    </ul>

                    <p className="text-xs text-muted-foreground">
                      <strong className="text-foreground">Explanation:</strong> {item.explanation}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {CHECK_LABELS.map(([key, label]) => {
                        const ok = Boolean(checks[key]);
                        return (
                          <span
                            key={String(key)}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                              ok
                                ? "border-border bg-background text-muted-foreground"
                                : "border-destructive/50 bg-destructive/10 text-destructive"
                            }`}
                          >
                            {ok ? (
                              <Check className="size-3" aria-hidden="true" />
                            ) : (
                              <XCircle className="size-3" aria-hidden="true" />
                            )}
                            {label}
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          variant={decision.status === "approved" ? "default" : "outline"}
                          size="sm"
                          onClick={() => handleDecision(item.itemKey, "approved", decision.note)}
                          className="min-h-8 gap-1 text-xs"
                        >
                          <Check className="size-3.5" aria-hidden="true" />
                          Approve
                        </Button>
                        <Button
                          variant={decision.status === "needs_fix" ? "default" : "outline"}
                          size="sm"
                          onClick={() => handleDecision(item.itemKey, "needs_fix", decision.note)}
                          className="min-h-8 gap-1 text-xs"
                        >
                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                          Needs fix
                        </Button>
                        <Button
                          variant={decision.status === "rejected" ? "destructive" : "outline"}
                          size="sm"
                          onClick={() => handleDecision(item.itemKey, "rejected", decision.note)}
                          className="min-h-8 gap-1 text-xs"
                        >
                          <XCircle className="size-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </div>

                      <input
                        type="text"
                        aria-label={`Review note for ${item.itemKey}`}
                        value={decision.note}
                        onChange={(e) =>
                          handleDecision(item.itemKey, decision.status, e.target.value)
                        }
                        placeholder="Optional fix note..."
                        className="field min-h-8 flex-1 text-xs sm:max-w-xs"
                      />
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
