import { describe, expect, it } from "vitest";
import { coerceLocalized, pickText, resolveScreenshot, writeLocalized } from "../../src/lib/locale";

describe("pickText", () => {
  it("prefers the locale, then English, then any filled locale", () => {
    expect(pickText({ en: "Hello", de: "Hallo" }, "de")).toBe("Hallo");
    expect(pickText({ en: "Hello", de: "" }, "de")).toBe("Hello");
    expect(pickText({ fr: "Bonjour" }, "de")).toBe("Bonjour");
    expect(pickText({}, "de")).toBe("");
    expect(pickText(undefined, "de")).toBe("");
  });
});

describe("resolveScreenshot", () => {
  it("fills every {locale} placeholder and leaves other paths alone", () => {
    expect(resolveScreenshot("/screenshots/{locale}/home-{locale}.png", "ja")).toBe("/screenshots/ja/home-ja.png");
    expect(resolveScreenshot("/screenshots/home.png", "ja")).toBe("/screenshots/home.png");
    expect(resolveScreenshot("data:image/png;base64,{locale}", "ja")).toBe("data:image/png;base64,{locale}");
    expect(resolveScreenshot(undefined, "ja")).toBe("");
  });
});

describe("writeLocalized", () => {
  it("sets one locale without mutating the field, and clears a locale when emptied", () => {
    const field = { en: "Hello" };
    expect(writeLocalized(field, "de", "Hallo")).toEqual({ en: "Hello", de: "Hallo" });
    expect(field).toEqual({ en: "Hello" });
    expect(writeLocalized({ en: "Hello", de: "Hallo" }, "de", "")).toEqual({ en: "Hello" });
    expect(writeLocalized(undefined, "en", "Hi")).toEqual({ en: "Hi" });
  });
});

describe("coerceLocalized", () => {
  it("migrates legacy strings and drops non-text values", () => {
    expect(coerceLocalized("Hello")).toEqual({ en: "Hello" });
    expect(coerceLocalized({ en: "Hello", de: 3, fr: null })).toEqual({ en: "Hello" });
    expect(coerceLocalized(["Hello"])).toEqual({});
    expect(coerceLocalized(undefined)).toEqual({});
  });
});
