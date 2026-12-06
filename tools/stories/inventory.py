"""Inventory scanner: pairs cover images, PDFs, and audio files by stripped base name."""

from __future__ import annotations

import argparse
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path

COVER_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".ogg", ".flac"}
PDF_EXTS = {".pdf"}


def strip_numeric_prefix(stem: str) -> str:
    cleaned = re.sub(r"^\d+[\s._-]+", "", stem.strip())
    return cleaned or stem.strip()


def to_slug(name: str) -> str:
    s = strip_numeric_prefix(name).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "story"


def to_title(name: str) -> str:
    base = strip_numeric_prefix(name)
    words = re.split(r"[\s_-]+", base)
    return " ".join(w.capitalize() for w in words if w)


@dataclass
class StorySourcePair:
    slug: str
    title: str
    pdf: str | None
    audio: str | None
    cover: str | None


def scan_inventory(input_dir: Path) -> dict:
    buckets: dict[str, StorySourcePair] = {}
    ignored: list[str] = []

    if not input_dir.exists():
        return {"matched": [], "unmatched": [], "ignored": []}

    for path in sorted(input_dir.iterdir()):
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        if ext not in COVER_EXTS | AUDIO_EXTS | PDF_EXTS:
            ignored.append(path.name)
            continue

        slug = to_slug(path.stem)
        title = to_title(path.stem)
        entry = buckets.setdefault(
            slug,
            StorySourcePair(slug=slug, title=title, pdf=None, audio=None, cover=None),
        )
        if ext in PDF_EXTS and entry.pdf is None:
            entry.pdf = str(path)
        elif ext in AUDIO_EXTS and entry.audio is None:
            entry.audio = str(path)
        elif ext in COVER_EXTS and entry.cover is None:
            entry.cover = str(path)

    matched: list[dict] = []
    unmatched: list[dict] = []
    for entry in buckets.values():
        missing = [
            kind
            for kind, val in (("pdf", entry.pdf), ("audio", entry.audio), ("cover", entry.cover))
            if val is None
        ]
        item = asdict(entry)
        item["missing"] = missing
        if entry.pdf and entry.audio:
            matched.append(item)
        else:
            unmatched.append(item)

    return {"matched": matched, "unmatched": unmatched, "ignored": ignored}


def main() -> None:
    parser = argparse.ArgumentParser(description="Pair cover/PDF/audio story files by base name.")
    parser.add_argument("--in", dest="input_dir", required=True, help="Input directory")
    args = parser.parse_args()
    result = scan_inventory(Path(args.input_dir))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
