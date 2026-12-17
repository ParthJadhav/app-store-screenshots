import { describe, expect, it } from "vitest";
import { pickText, writeLocalized } from "@/lib/locale";
import { translationFields, translationFor } from "@/lib/translations";
import type { Slide } from "@/lib/types";

const slide: Slide = {
  id: "test", layout: "no-device", label: { en: "Ready" }, headline: { en: "Start here" }, screenshot: "",
  textElements: [{ id: "badge", text: { de: "Hallo" }, transform: { x: 0, y: 0, width: 100, height: 50 } }],
};

describe("translation review", () => {
  it("lists captions and overlays in display order, using the overlay id for edits", () => {
    expect(translationFields(slide, "watchos").map(({ key }) => key)).toEqual(["label", "headline", "text:badge"]);
  });

  it("only offers the tagline for a feature graphic", () => {
    expect(translationFields(slide, "feature-graphic")).toEqual([{ key: "headline", name: "Tagline", text: slide.headline }]);
  });

  it("keeps the source alongside a translation and uses the same fallback as the canvas", () => {
    const field = { fr: "Salut", en: "Hello", de: "Hallo" };
    expect(translationFor(field, "de")).toEqual({ value: "Hallo", source: "en", missing: false });
    const cleared = writeLocalized(field, "de", "");
    const review = translationFor(cleared, "de");
    expect(review).toEqual({ source: "en", value: "", missing: true });
    expect(cleared[review.source!]).toBe(pickText(cleared, "de"));
    expect(translationFor(field, "en").source).toBe("fr");
    expect(translationFor({ fr: "", ar: "مرحبا" }, "de").source).toBe("ar");
  });

  it("does not flag an unused field or an explicit same-language copy", () => {
    expect(translationFor({}, "de").missing).toBe(false);
    expect(translationFor({ en: "Hello" }, "constructor").missing).toBe(true);
    expect(pickText({ en: "Hello" }, "constructor")).toBe("Hello");
    expect(translationFor({ en: "Pro", de: "Pro" }, "de").missing).toBe(false);
    expect(translationFor({ de: "Hallo" }, "de").source).toBeUndefined();
  });
});
