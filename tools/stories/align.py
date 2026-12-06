"""Sentence-level audio alignment using faster-whisper (small.en) word timestamps."""

from __future__ import annotations

import argparse
import json
import re
from difflib import SequenceMatcher
from pathlib import Path
from faster_whisper import WhisperModel


def _norm_tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9']+", text.lower()) if t]


def align_sentences_with_whisper(
    audio_path: Path,
    sentences: list[str],
    model_size: str = "small.en",
    confidence_threshold: float = 0.72,
) -> list[dict]:
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments_iter, _info = model.transcribe(str(audio_path), word_timestamps=True, language="en")

    whisper_words: list[dict] = []
    for seg in segments_iter:
        if not seg.words:
            continue
        for w in seg.words:
            clean = re.sub(r"[^a-z0-9']", "", w.word.lower())
            if not clean:
                continue
            whisper_words.append(
                {
                    "word": clean,
                    "start_ms": int(round(w.start * 1000)),
                    "end_ms": int(round(w.end * 1000)),
                    "prob": float(getattr(w, "probability", 0.85) or 0.85),
                }
            )

    aligned: list[dict] = []
    cursor = 0
    total_w = len(whisper_words)

    for idx, sent in enumerate(sentences, start=1):
        sent_tokens = _norm_tokens(sent)
        if not sent_tokens or total_w == 0 or cursor >= total_w:
            prev_end = aligned[-1]["end_ms"] if aligned else 0
            aligned.append(
                {
                    "id": f"seg-{idx:02d}",
                    "text": sent,
                    "start_ms": prev_end,
                    "end_ms": prev_end + 2500,
                    "confidence": 0.4,
                    "lowConfidence": True,
                }
            )
            continue

        window_end = min(total_w, cursor + max(len(sent_tokens) * 2, len(sent_tokens) + 6))
        best_slice = (cursor, min(total_w, cursor + len(sent_tokens)))
        best_ratio = -1.0

        for start in range(cursor, min(window_end, cursor + 6)):
            end = min(total_w, start + len(sent_tokens))
            if end <= start:
                continue
            cand_words = [w["word"] for w in whisper_words[start:end]]
            ratio = SequenceMatcher(None, sent_tokens, cand_words).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                best_slice = (start, end)

        s_idx, e_idx = best_slice
        matched = whisper_words[s_idx:e_idx]
        start_ms = matched[0]["start_ms"]
        end_ms = max(start_ms + 300, matched[-1]["end_ms"])
        avg_prob = sum(w["prob"] for w in matched) / len(matched)
        confidence = round(max(0.0, min(1.0, (avg_prob * 0.6) + (max(0.0, best_ratio) * 0.4))), 3)

        cursor = e_idx
        aligned.append(
            {
                "id": f"seg-{idx:02d}",
                "text": sent,
                "start_ms": start_ms,
                "end_ms": end_ms,
                "confidence": confidence,
                "lowConfidence": confidence < confidence_threshold,
            }
        )

    return aligned


def main() -> None:
    parser = argparse.ArgumentParser(description="Align story sentences with faster-whisper timestamps.")
    parser.add_argument("--audio", required=True)
    parser.add_argument("--sentences-json", required=True)
    parser.add_argument("--model", default="small.en")
    parser.add_argument("--threshold", type=float, default=0.72)
    args = parser.parse_args()

    sentences = json.loads(Path(args.sentences_json).read_text(encoding="utf-8"))
    out = align_sentences_with_whisper(Path(args.audio), sentences, args.model, args.threshold)
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
