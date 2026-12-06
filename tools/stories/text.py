"""PDF text extractor with Tesseract OCR fallback and sentence segmentation."""

from __future__ import annotations

import argparse
import io
import json
import re
from pathlib import Path

import fitz  # PyMuPDF
from PIL import Image
import pytesseract


def clean_extracted_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"-\n([A-Za-z])", r"\1", text)
    text = re.sub(r"\n+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def split_sentences(text: str) -> list[str]:
    if not text.strip():
        return []
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p.strip() for p in parts if p.strip()]


def extract_pdf_sentences(
    pdf_path: Path,
    tesseract_cmd: str | None = None,
    min_chars_before_ocr: int = 30,
) -> dict:
    if tesseract_cmd:
        pytesseract.pytesseract.tesseract_cmd = tesseract_cmd

    doc = fitz.open(str(pdf_path))
    pages_text: list[str] = []
    used_ocr = False

    for page in doc:
        page_str = clean_extracted_text(page.get_text("text"))
        if len(page_str) < min_chars_before_ocr:
            pix = page.get_pixmap(dpi=250)
            img = Image.open(io.BytesIO(pix.tobytes("png")))
            ocr_raw = pytesseract.image_to_string(img, lang="eng")
            page_str = clean_extracted_text(ocr_raw)
            used_ocr = True
        if page_str:
            pages_text.append(page_str)

    combined = clean_extracted_text(" ".join(pages_text))
    sentences = split_sentences(combined)
    word_count = len([w for w in combined.split(" ") if w.strip()])

    return {
        "text": combined,
        "sentences": sentences,
        "wordCount": word_count,
        "usedOcr": used_ocr,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract and clean sentences from PDF with OCR fallback.")
    parser.add_argument("--pdf", required=True)
    parser.add_argument("--tesseract-cmd", default=None)
    args = parser.parse_args()
    result = extract_pdf_sentences(Path(args.pdf), args.tesseract_cmd)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
