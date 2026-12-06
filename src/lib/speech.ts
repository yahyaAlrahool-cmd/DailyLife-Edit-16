/** Browser speech-recognition helpers (Web Speech API). No audio is ever recorded or stored — only recognized text. */
export type RecognitionIssueKind =
  | "permission"
  | "no-microphone"
  | "network"
  | "language"
  | "no-speech"
  | "aborted"
  | "unstable"
  | "unknown";
export type RecognitionIssue = { kind: RecognitionIssueKind; message: string; fatal: boolean };

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string } | undefined;
}
export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechRecognitionResultLike | undefined };
}
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function classifyRecognitionError(code: string): RecognitionIssue {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return {
        kind: "permission",
        fatal: true,
        message:
          "Microphone access is blocked. Allow the microphone for this site in your browser settings, then tap the microphone again.",
      };
    case "audio-capture":
      return {
        kind: "no-microphone",
        fatal: true,
        message: "No microphone was found. Connect or enable a microphone and try again.",
      };
    case "network":
      return {
        kind: "network",
        fatal: false,
        message: "Speech connection hiccup — trying to keep listening.",
      };
    case "language-not-supported":
      return {
        kind: "language",
        fatal: true,
        message: "This browser can’t recognize English speech. You can type what you said instead.",
      };
    case "no-speech":
      return {
        kind: "no-speech",
        fatal: false,
        message: "No speech was heard yet. Keep going whenever you’re ready.",
      };
    case "aborted":
      return { kind: "aborted", fatal: false, message: "" };
    default:
      return {
        kind: "unknown",
        fatal: true,
        message: "Speech recognition stopped unexpectedly. Tap the microphone to try again.",
      };
  }
}

/** Joins recognized fragments with single spaces. */
export function appendTranscript(base: string, addition: string): string {
  const a = addition.replace(/\s+/g, " ").trim();
  const b = base.replace(/\s+/g, " ").trim();
  if (!a) return b;
  return b ? `${b} ${a}` : a;
}

/** True when recognition keeps ending right after it starts (more than `limit` restarts inside `windowMs`). */
export function isRestartStorm(stamps: number[], now: number, limit = 6, windowMs = 6000): boolean {
  return stamps.filter((t) => now - t <= windowMs).length > limit;
}
export const STORM_ISSUE: RecognitionIssue = {
  kind: "unstable",
  fatal: true,
  message:
    "Speech recognition keeps stopping. Check your microphone and connection, then tap the microphone again — or type what you said instead.",
};
