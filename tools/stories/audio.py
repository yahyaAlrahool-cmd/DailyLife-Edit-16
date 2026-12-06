"""Audio processor: transcodes story audio to mono 64 kbps MP3 normalized around -16 LUFS."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


def process_audio(input_path: Path, output_mp3: Path, ffmpeg_bin: str = "ffmpeg") -> dict:
    output_mp3.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-i",
        str(input_path),
        "-ac",
        "1",
        "-ar",
        "24000",
        "-b:a",
        "64k",
        "-af",
        "loudnorm=I=-16:TP=-1.5:LRA=11",
        str(output_mp3),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    probe_cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(output_mp3),
    ]
    probe = subprocess.run(probe_cmd, check=False, text=True, capture_output=True)
    duration_sec = float(probe.stdout.strip()) if probe.stdout.strip() else 0.0
    return {
        "output": str(output_mp3),
        "bitrate": "64k",
        "channels": 1,
        "targetLufs": -16,
        "duration_ms": int(round(duration_sec * 1000)),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Normalize and encode story audio to mono 64k MP3.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    info = process_audio(Path(args.input), Path(args.output), args.ffmpeg)
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
