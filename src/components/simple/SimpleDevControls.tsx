import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  Bot,
  Clock,
  Copy,
  Mic,
  RotateCcw,
  Trash2,
  Unlock,
  Volume2,
  Wrench,
} from "lucide-react";
import {
  fetchTutorQuotaStatus,
  getTutorDiagnosticsSnapshot,
  isLiveAiTutorEnabled,
  subscribeTutorDiagnostics,
  type TutorClientDiagnosticsSnapshot,
} from "@/services/tutor";
import type { AiQuotaState } from "@/services/learningPath.schemas";
import { useSimpleStore } from "@/lib/simple/store/useSimpleStore";
import {
  audioManager,
  subscribeAudioDiagnostics,
  type AudioDiagnosticsSnapshot,
} from "@/lib/simple/audio/audio-manager";
import {
  subscribeSubtitleTelemetry,
  type PlaybackTelemetrySnapshot,
} from "@/lib/simple/subtitle-player";
import {
  getMicDiagnostics,
  subscribeMicDiagnostics,
  type MicDiagnosticsSnapshot,
} from "@/lib/simple/useSpeechRecognition";
import {
  attachFreezeObserver,
  clearFreezeLogs,
  getFreezeLogs,
  isFreezeLoggerArmed,
  logPerfEvent,
  setFreezeLoggerArmed,
  subscribeFreezeLogs,
  type FreezeLogEntry,
} from "@/lib/simple/perf-logger";
import { formatMmSs } from "@/lib/simple/session-timer";

const BUILD_STAMP_KEY = "dh-simple-build-stamp";
const APP_VERSION = "v2.1";

export function SimpleDevControls({
  stageId,
  onJumpToStep,
}: {
  stageId?: string;
  onJumpToStep?: (step: number) => void;
}) {
  const [open, setOpen] = useState(false);

  if (!import.meta.env.DEV) return null;

  return (
    <section
      aria-label="DEV ONLY Simple Mode controls"
      className="dh-simple-card space-y-3 border-dashed border-[#2fd37a]/40 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-[#2fd37a]">
          <Wrench className="size-3.5" aria-hidden="true" />
          DEV ONLY · Simple Mode
        </span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="dh-simple-btn dh-simple-btn-surface min-h-[34px] px-3 text-xs"
        >
          {open ? "Hide DEV Tools" : "Open DEV Tools"}
        </button>
      </div>

      {open && <SimpleDevPanelBody stageId={stageId} onJumpToStep={onJumpToStep} />}
    </section>
  );
}

function SimpleDevPanelBody({
  stageId,
  onJumpToStep,
}: {
  stageId?: string | undefined;
  onJumpToStep?: ((step: number) => void) | undefined;
}) {
  const { settings, progress, updateSettings, updateProgress, resetAll } = useSimpleStore();
  const [minutesInput, setMinutesInput] = useState(String(settings.dailyGoalMinutes));
  const [stepInput, setStepInput] = useState("1");
  const [status, setStatus] = useState<string | null>(null);
  const [buildStamp, setBuildStamp] = useState<string>(`${APP_VERSION} (dev)`);

  // Timer check stopwatch (real performance.now() vs active playback counter)
  const [telemetry, setTelemetry] = useState<PlaybackTelemetrySnapshot | null>(null);
  const [audioDiag, setAudioDiag] = useState<AudioDiagnosticsSnapshot>(() =>
    audioManager.getDiagnosticsSnapshot(),
  );
  const [micDiag, setMicDiag] = useState<MicDiagnosticsSnapshot>(() => getMicDiagnostics());
  const [freezeArmed, setFreezeArmed] = useState<boolean>(() => isFreezeLoggerArmed());
  const [freezeLogs, setFreezeLogs] = useState<readonly FreezeLogEntry[]>(() => getFreezeLogs());
  const [stopwatchRunning, setStopwatchRunning] = useState(false);
  const [stopwatchMs, setStopwatchMs] = useState(0);
  const [tutorQuota, setTutorQuota] = useState<AiQuotaState | null>(null);
  const [tutorDiag, setTutorDiag] = useState<TutorClientDiagnosticsSnapshot>(() =>
    getTutorDiagnosticsSnapshot(),
  );
  const tutorEnabled = isLiveAiTutorEnabled();
  const stopwatchStartPerfRef = useRef<number | null>(null);
  const stopwatchAccumRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void fetchTutorQuotaStatus(stageId).then((snap) => {
      if (active) setTutorQuota(snap);
    });
    const unsubDiag = subscribeTutorDiagnostics(setTutorDiag);
    return () => {
      active = false;
      unsubDiag();
    };
  }, [stageId]);

  useEffect(() => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    const stamp = `${APP_VERSION} · ${now.toISOString().slice(0, 10)} ${hh}:${mm}:${ss}`;
    setBuildStamp(stamp);
    try {
      window.sessionStorage.setItem(BUILD_STAMP_KEY, stamp);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    return subscribeAudioDiagnostics(setAudioDiag);
  }, []);

  useEffect(() => {
    return subscribeMicDiagnostics(setMicDiag);
  }, []);

  useEffect(() => {
    const unsub = subscribeFreezeLogs(() => {
      setFreezeLogs(getFreezeLogs());
      setFreezeArmed(isFreezeLoggerArmed());
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!freezeArmed) return;
    return attachFreezeObserver();
  }, [freezeArmed]);

  useEffect(() => {
    return subscribeSubtitleTelemetry((snap) => {
      setTelemetry(snap);
      if (snap && snap.status === "playing") {
        if (stopwatchStartPerfRef.current === null) {
          stopwatchStartPerfRef.current = performance.now();
          setStopwatchRunning(true);
        }
      } else if (stopwatchStartPerfRef.current !== null) {
        stopwatchAccumRef.current += Math.max(0, performance.now() - stopwatchStartPerfRef.current);
        stopwatchStartPerfRef.current = null;
        setStopwatchMs(Math.round(stopwatchAccumRef.current));
        setStopwatchRunning(false);
      }
    });
  }, []);

  useEffect(() => {
    if (!stopwatchRunning) return;
    const id = setInterval(() => {
      if (stopwatchStartPerfRef.current !== null) {
        setStopwatchMs(
          Math.round(
            stopwatchAccumRef.current + (performance.now() - stopwatchStartPerfRef.current),
          ),
        );
      }
    }, 100);
    return () => clearInterval(id);
  }, [stopwatchRunning]);

  const appElapsedMs = telemetry?.elapsedMs ?? 0;
  const driftPct =
    stopwatchMs >= 500 ? (((appElapsedMs - stopwatchMs) / stopwatchMs) * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#a8a2a3]">
        <span>Build {buildStamp}</span>
        <span>
          Stage {progress.currentStageNumber} · {settings.dailyGoalMinutes}m/day
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            void updateProgress({ devUnlockAllStages: !progress.devUnlockAllStages });
            setStatus(
              !progress.devUnlockAllStages
                ? "Unlocked all stages & grammar stages."
                : "Restored normal stage locks.",
            );
          }}
          className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
        >
          <Unlock className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
          <span>{progress.devUnlockAllStages ? "Simple unlocked" : "Unlock Simple stages"}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            void updateProgress({ devFpsOverlay: !progress.devFpsOverlay });
            setStatus(!progress.devFpsOverlay ? "FPS overlay enabled." : "FPS overlay hidden.");
          }}
          className="dh-simple-btn dh-simple-btn-surface min-h-[38px] px-3 text-xs"
        >
          <Activity className="size-3.5 text-[#ffb454]" aria-hidden="true" />
          <span>{progress.devFpsOverlay ? "Hide FPS" : "Show FPS overlay"}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <label htmlFor="dev-simple-minutes" className="text-xs text-[#a8a2a3]">
            Minutes:
          </label>
          <input
            id="dev-simple-minutes"
            type="number"
            min={30}
            max={360}
            step={15}
            value={minutesInput}
            onChange={(e) => setMinutesInput(e.target.value)}
            className="h-9 w-20 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-2 font-mono text-xs text-[#f4f1f0]"
          />
          <button
            type="button"
            onClick={() => {
              const val = Math.max(30, Math.min(360, Number(minutesInput) || 60));
              void updateSettings({ dailyGoalMinutes: val });
              setMinutesInput(String(val));
              setStatus(`Daily minutes overridden to ${val} min.`);
            }}
            className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
          >
            Set goal
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="dev-simple-step" className="text-xs text-[#a8a2a3]">
            Step:
          </label>
          <select
            id="dev-simple-step"
            value={stepInput}
            onChange={(e) => setStepInput(e.target.value)}
            className="h-9 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-2 text-xs text-[#f4f1f0]"
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
              <option key={s} value={s}>
                Step {s}
              </option>
            ))}
          </select>
          {onJumpToStep ? (
            <button
              type="button"
              onClick={() => {
                const step = Number(stepInput) || 1;
                onJumpToStep(step);
                setStatus(`Jumped to step ${step}.`);
              }}
              className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
            >
              Jump
            </button>
          ) : (
            <Link
              to="/learn/session/$stageId"
              params={{ stageId: stageId ?? progress.activeStageId }}
              search={{ step: Number(stepInput) || 1 }}
              className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
            >
              Jump
            </Link>
          )}
        </div>

        <Link
          to="/dev/review"
          className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs"
        >
          <span>Content Review (/dev/review)</span>
        </Link>

        <button
          type="button"
          onClick={() => {
            void resetAll();
            setStatus("Cleared dh-simple-mode-v2.");
          }}
          className="dh-simple-btn dh-simple-btn-surface min-h-[36px] px-3 text-xs text-[#ff5d5d]"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Timer check row (DEV only) */}
      <div className="dh-simple-tabular flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 font-mono text-xs text-[#a8a2a3]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f1f0]">
            <Clock className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
            Timer check
          </span>
          <span>
            Stopwatch:{" "}
            <strong className="text-[#f4f1f0]">
              {formatMmSs(stopwatchMs / 1000)} ({stopwatchMs}ms)
            </strong>
          </span>
          <span>
            App counter:{" "}
            <strong className="text-[#2fd37a]">
              {formatMmSs(appElapsedMs / 1000)} ({appElapsedMs}ms)
            </strong>
          </span>
          <span>
            Drift:{" "}
            <strong
              className={Math.abs(Number(driftPct)) > 2 ? "text-[#ffb454]" : "text-[#2fd37a]"}
            >
              {Number(driftPct) > 0 ? `+${driftPct}%` : `${driftPct}%`}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (stopwatchRunning) {
                if (stopwatchStartPerfRef.current !== null) {
                  stopwatchAccumRef.current += performance.now() - stopwatchStartPerfRef.current;
                  stopwatchStartPerfRef.current = null;
                }
                setStopwatchMs(Math.round(stopwatchAccumRef.current));
                setStopwatchRunning(false);
              } else {
                stopwatchStartPerfRef.current = performance.now();
                setStopwatchRunning(true);
              }
            }}
            className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
          >
            {stopwatchRunning ? "Stop" : "Start"}
          </button>
          <button
            type="button"
            onClick={() => {
              stopwatchAccumRef.current = 0;
              stopwatchStartPerfRef.current = stopwatchRunning ? performance.now() : null;
              setStopwatchMs(0);
            }}
            className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#a8a2a3]"
          >
            Zero
          </button>
        </div>
      </div>

      {/* Audio check row (DEV only) */}
      <div className="dh-simple-tabular flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 font-mono text-xs text-[#a8a2a3]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f1f0]">
            <Volume2 className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
            Audio check
          </span>
          <span>
            Voices: <strong className="text-[#f4f1f0]">{audioDiag.voicesCount}</strong>
          </span>
          <span>
            Selected:{" "}
            <strong className="text-[#f4f1f0]">{audioDiag.selectedVoice ?? "none"}</strong>
          </span>
          <span>
            Speaking:{" "}
            <strong className={audioDiag.speaking ? "text-[#2fd37a]" : "text-[#f4f1f0]"}>
              {audioDiag.speaking ? "true" : "false"}
            </strong>
          </span>
          <span>
            Event: <strong className="text-[#f4f1f0]">{audioDiag.lastUtteranceEvent}</strong>
          </span>
          <span>
            Error:{" "}
            <strong className={audioDiag.lastUtteranceError ? "text-[#ffb454]" : "text-[#2fd37a]"}>
              {audioDiag.lastUtteranceError ?? "none"}
            </strong>
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            audioManager.speakText("Audio check.", {
              rate: settings.audioSpeed,
              onWarning: (msg) => setStatus(msg),
            });
          }}
          className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
        >
          Test audio
        </button>
      </div>

      {/* Mic check row (DEV only) */}
      <div className="dh-simple-tabular flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 font-mono text-xs text-[#a8a2a3]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f1f0]">
            <Mic className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
            Mic check
          </span>
          <span>
            State:{" "}
            <strong
              className={
                micDiag.state === "listening"
                  ? "text-[#2fd37a]"
                  : micDiag.state === "restarting" || micDiag.state === "error"
                    ? "text-[#ffb454]"
                    : "text-[#f4f1f0]"
              }
            >
              {micDiag.state}
            </strong>
          </span>
          <span>
            Restarts: <strong className="text-[#f4f1f0]">{micDiag.restarts}</strong>
          </span>
          <span>
            Last error:{" "}
            <strong className={micDiag.lastError ? "text-[#ffb454]" : "text-[#2fd37a]"}>
              {micDiag.lastError ?? "none"}
            </strong>
          </span>
        </div>
      </div>

      {/* AI check row (DEV only — mounts only when DEV Tools is opened) */}
      <div
        data-testid="dev-ai-check-row"
        className="dh-simple-tabular flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 font-mono text-xs text-[#a8a2a3]"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f1f0]">
            <Bot className="size-3.5 text-[#2fd37a]" aria-hidden="true" />
            AI check
          </span>
          <span>
            Flag:{" "}
            <strong className={tutorEnabled ? "text-[#2fd37a]" : "text-[#a8a2a3]"}>
              {tutorEnabled ? "on" : "off"}
            </strong>
          </span>
          <span>
            Last call time:{" "}
            <strong className="text-[#f4f1f0]">
              {tutorDiag.lastCallAtIso ? tutorDiag.lastCallAtIso.slice(11, 19) : "never"}
            </strong>
          </span>
          <span>
            Last call:{" "}
            <strong
              className={
                tutorDiag.lastCallOutcome === "success"
                  ? "text-[#2fd37a]"
                  : tutorDiag.lastCallOutcome === "fail"
                    ? "text-[#ffb454]"
                    : "text-[#a8a2a3]"
              }
            >
              {tutorDiag.lastCallOutcome}
            </strong>
          </span>
          <span>
            Calls today:{" "}
            <strong className="text-[#f4f1f0]">
              {tutorQuota
                ? `${Math.max(tutorQuota.callsUsed, tutorDiag.callsToday)}/${tutorQuota.dailyLimit}`
                : `${tutorDiag.callsToday}/${tutorDiag.dailyLimit}`}
            </strong>
          </span>
          <span>
            Cache hits:{" "}
            <strong className="text-[#f4f1f0]">{tutorQuota ? tutorQuota.cacheHits : 0}</strong>
          </span>
          <span>
            Error:{" "}
            <strong
              className={
                tutorQuota && tutorQuota.lastErrorKind !== "none"
                  ? "text-[#ffb454]"
                  : "text-[#2fd37a]"
              }
            >
              {tutorQuota?.lastErrorKind ?? tutorDiag.lastCallError ?? "none"}
            </strong>
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            void fetchTutorQuotaStatus(stageId).then((snap) => setTutorQuota(snap));
          }}
          className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
        >
          Refresh quota
        </button>
      </div>

      {/* Freeze logger row (DEV only) */}
      <div className="space-y-2 rounded-[10px] border border-[#2b2728] bg-[#0f0d0e] px-3 py-2 font-mono text-xs text-[#a8a2a3]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f1f0]">
              <Activity className="size-3.5 text-[#ffb454]" aria-hidden="true" />
              Freeze logger
            </span>
            <span className={freezeArmed ? "text-[#2fd37a]" : "text-[#a8a2a3]"}>
              {freezeArmed ? "armed" : "off"} · {freezeLogs.length} events
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !freezeArmed;
                setFreezeLoggerArmed(next);
                setFreezeArmed(next);
                setStatus(
                  next
                    ? "Freeze logger armed — captures long tasks (>=50ms) and stage events."
                    : "Freeze logger turned off.",
                );
              }}
              className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
            >
              {freezeArmed ? "Stop logger" : "Arm Freeze logger"}
            </button>
            <button
              type="button"
              onClick={() => {
                setFreezeLoggerArmed(true);
                setFreezeArmed(true);
                logPerfEvent("manual:mark", stageId ?? "dev-panel");
              }}
              className="rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
            >
              Mark now
            </button>
            <button
              type="button"
              onClick={() => {
                const text = freezeLogs
                  .map(
                    (e) =>
                      `${e.atIso} [${e.perfMs}ms] ${e.kind}${e.durationMs !== undefined ? ` (${e.durationMs}ms)` : ""}: ${e.detail}`,
                  )
                  .join("\n");
                void navigator.clipboard?.writeText(text || "No freeze logs captured.");
                setStatus("Copied freeze log to clipboard.");
              }}
              className="inline-flex items-center gap-1 rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1f0]"
            >
              <Copy className="size-3" aria-hidden="true" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              onClick={() => {
                clearFreezeLogs();
                setStatus("Cleared freeze log.");
              }}
              className="inline-flex items-center gap-1 rounded border border-[#2b2728] bg-[#1b1819] px-2.5 py-1 text-[11px] font-semibold text-[#a8a2a3]"
            >
              <Trash2 className="size-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {freezeLogs.length > 0 && (
          <div className="space-y-0.5 border-t border-[#231f21] pt-1.5 text-[11px]">
            {freezeLogs.slice(-10).map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center gap-2">
                <span className="text-[#5d5658]">{entry.atIso}</span>
                <span
                  className={
                    entry.durationMs !== undefined && entry.durationMs >= 50
                      ? "font-semibold text-[#ffb454]"
                      : "text-[#2fd37a]"
                  }
                >
                  {entry.kind}
                  {entry.durationMs !== undefined ? ` (${entry.durationMs}ms)` : ""}
                </span>
                <span className="text-[#a8a2a3]">{entry.detail}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {status && (
        <p role="status" className="text-xs text-[#a8a2a3]">
          {status}
        </p>
      )}
    </div>
  );
}
