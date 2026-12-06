# Daily Hour Stories Pipeline (Local, Windows-friendly, Free Tools Only)

Turns matched sets of `<prefix>story_title.{pdf,mp3,jpg|png|webp}` into:
- Mono `64 kbps` MP3 loudness-normalized to `-16 LUFS` (`ffmpeg`)
- Cover images in WebP at widths `400` and `1200` (`Pillow`)
- Clean extracted/OCR sentences from PDF (`PyMuPDF` + `Tesseract OCR` fallback)
- Word-aligned sentence timestamps (`start_ms`, `end_ms`, `confidence`) using `faster-whisper` (`small.en`)
- `<slug>.json`, `manifest.json`, and **draft** SQL files (`DRY-RUN.sql` and `APPLY.sql`) inside `tools\stories\out` (never auto-applied to any database).

---

## Windows `cmd` Setup (Free Tools Only)

1. Install **Python 3.10+** (64-bit) from https://www.python.org/downloads/ (check **Add python.exe to PATH**).
2. Install **ffmpeg** and **Tesseract OCR** using Windows `winget` in `cmd`:
   ```cmd
   winget install Gyan.FFmpeg
   winget install UB-Mannheim.TesseractOCR
   ```
   Verify both are available in a new `cmd` window:
   ```cmd
   ffmpeg -version
   tesseract --version
   ```
   *(If `tesseract` is not in PATH, add `C:\Program Files\Tesseract-OCR` to PATH or pass `--tesseract-cmd "C:\Program Files\Tesseract-OCR\tesseract.exe"`.)*

3. Create and activate a Python virtual environment from the project root in `cmd`:
   ```cmd
   cd tools\stories
   python -m venv .venv
   .venv\Scripts\activate.bat
   pip install -r requirements.txt
   ```

4. Place your raw source files inside `tools\stories\in\` with matching base names (numeric prefixes like `01_`, `02-`, or `3 ` are stripped automatically):
   ```text
   tools\stories\in\
     01_morning_bread.pdf
     01_morning_bread.mp3
     01_morning_bread.jpg
   ```

---

## Running Each Step on Windows `cmd`

1. Check matched vs. unmatched files:
   ```cmd
   python inventory.py --in in
   ```

2. Run the full build pipeline (audio + covers + text/OCR + Whisper alignment + manifest + SQL drafts):
   ```cmd
   python build.py --in in --out out
   ```
   Optional flags:
   - `--model small.en` (default `small.en`, local CPU/int8 or GPU)
   - `--stage-map stage-map.json` (optional JSON mapping `slug -> stageId`, e.g. `{"morning-bread": "A1-1"}`)
   - `--confidence-threshold 0.72` (default `0.72` flags low-confidence segments for manual review)

3. Review generated files in `tools\stories\out\`:
   - `out\manifest.json`
   - `out\<slug>.json`
   - `out\<slug>.mp3`, `out\<slug>-400.webp`, `out\<slug>-1200.webp`
   - `out\DRY-RUN.sql` & `out\APPLY.sql` (DRAFTS only — review before copying assets to `public\stories\`)

4. To use a built story in the local app, copy the built `.mp3`, `.webp`, and `.json` files to `public\stories\` (matching `audioUrl: "/stories/<slug>.mp3"`).
