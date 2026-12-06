import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AR_DRAFT } from "@/content/simple/mock/ar-draft";
import { resolveArabicText, resolveArabicWord, resolveDisplayArabic } from "@/lib/simple/arabic";
import { ArabicText } from "@/components/simple/stage/ArabicText";
import { TapTranslate } from "@/components/simple/stage/TapTranslate";

describe("Arabic translation precedence, draft toggle, TapTranslate, and draft badge", () => {
  afterEach(() => {
    cleanup();
  });

  it("prefers verified dataset Arabic over draft when both exist", () => {
    const en = "My name is Sam.";
    expect(AR_DRAFT.sentences[en]).toBeTruthy();

    const resolved = resolveArabicText(en, "اسمي سام (موثق)");
    expect(resolved).toEqual({
      text: "اسمي سام (موثق)",
      source: "verified",
    });
  });

  it("falls back to draft Arabic only when verified is null or whitespace", () => {
    const en = "Today is my first morning at a new school.";
    expect(resolveArabicText(en, null)).toEqual({
      text: AR_DRAFT.sentences[en],
      source: "draft",
    });
    expect(resolveArabicText(en, "   ")).toEqual({
      text: AR_DRAFT.sentences[en],
      source: "draft",
    });
  });

  it("resolves word translations from AR_DRAFT.words with verified precedence", () => {
    expect(AR_DRAFT.words["kite"]).toBe("طائرة ورقية");
    expect(resolveArabicWord("kite", null)).toEqual({
      text: "طائرة ورقية",
      source: "draft",
    });
    expect(resolveArabicWord("kite", "طائرة ورقية (موثق)")).toEqual({
      text: "طائرة ورقية (موثق)",
      source: "verified",
    });
  });

  it("returns null when neither verified nor draft Arabic exists (never invents)", () => {
    expect(resolveArabicText("An untranslated custom sentence.", null)).toBeNull();
    expect(resolveArabicWord("zzzznonexistentword", null)).toBeNull();
  });

  it("respects both showArabic and showDraftArabic toggles", () => {
    const en = "My name is Sam.";
    expect(resolveDisplayArabic(false, en, "اسمي سام")).toBeNull();
    expect(resolveDisplayArabic(false, en, null)).toBeNull();
    expect(resolveDisplayArabic(true, en, null)?.source).toBe("draft");
    expect(
      resolveDisplayArabic(true, en, null, { showDraftArabic: false, kind: "sentence" }),
    ).toBeNull();
    expect(
      resolveDisplayArabic(true, en, "اسمي سام", { showDraftArabic: false, kind: "sentence" }),
    ).toEqual({
      text: "اسمي سام",
      source: "verified",
    });
  });

  it("renders the subtle draft tag only when source is draft and never on verified", () => {
    const { rerender } = render(<ArabicText text="اسمي سام." source="draft" />);
    expect(screen.getByText("draft")).toBeInTheDocument();

    rerender(<ArabicText text="اسمي سام." source="verified" />);
    expect(screen.queryByText("draft")).not.toBeInTheDocument();
  });

  it("TapTranslate starts hidden in English, swaps to Arabic with draft badge on tap, and swaps back", () => {
    render(
      <TapTranslate
        englishText="My name is Sam."
        showArabic={true}
        showDraftArabic={true}
        kind="sentence"
      />,
    );

    const trigger = screen.getByRole("button");
    expect(trigger).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(AR_DRAFT.sentences["My name is Sam."] ?? "")).toBeInTheDocument();
    expect(screen.getByText("draft")).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-pressed", "false");
  });

  it("TapTranslate omits draft badge for verified Arabic and renders plain English when no Arabic exists", () => {
    const { rerender } = render(
      <TapTranslate
        englishText="My name is Sam."
        verifiedArabic="اسمي سام."
        showArabic={true}
        kind="sentence"
      />,
    );

    const trigger = screen.getByRole("button");
    fireEvent.click(trigger);
    expect(screen.queryByText("draft")).not.toBeInTheDocument();

    rerender(
      <TapTranslate
        englishText="Completely custom sentence without translation."
        verifiedArabic={null}
        showArabic={true}
        kind="sentence"
      />,
    );

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("Completely custom sentence without translation.")).toBeInTheDocument();
  });
});
