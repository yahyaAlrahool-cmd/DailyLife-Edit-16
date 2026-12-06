"""Cover processor: emits responsive WebP variants at widths 400 and 1200."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image


def build_covers(input_image: Path, out_dir: Path, slug: str) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    outputs: dict[str, str] = {}

    with Image.open(input_image) as img:
        rgb = img.convert("RGB")
        orig_w, orig_h = rgb.size
        for width in (400, 1200):
            target_h = max(1, int(round(orig_h * (width / orig_w))))
            resized = rgb.resize((width, target_h), Image.Resampling.LANCZOS)
            out_path = out_dir / f"{slug}-{width}.webp"
            resized.save(out_path, format="WEBP", quality=82, method=6)
            outputs[f"cover{width}"] = str(out_path)

    return outputs


def main() -> None:
    parser = argparse.ArgumentParser(description="Create 400w and 1200w WebP covers.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--slug", required=True)
    args = parser.parse_args()
    res = build_covers(Path(args.input), Path(args.out), args.slug)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
