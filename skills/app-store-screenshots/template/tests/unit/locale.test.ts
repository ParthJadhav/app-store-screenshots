import { describe, expect, it } from "vitest";
import { SUGGESTED_LOCALES, cleanLocaleCode, coerceLocalized, isLocaleCode, localeName, pickText, resolveScreenshot, writeLocalized } from "../../src/lib/locale";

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

describe("locale codes", () => {
  it("accepts codes that are safe as folder names and refuses anything path-like", () => {
    for (const code of ["en", "pt-BR", "zh-Hans", "pt_BR", "es-419"]) expect(isLocaleCode(code)).toBe(true);
    for (const code of ["", "../etc", "en/us", "en us", "en-", "-en", "a".repeat(36), 5, null]) expect(isLocaleCode(code)).toBe(false);
  });

  it("cleans a typed code into its usual spelling", () => {
    expect(cleanLocaleCode("  pt-br ")).toBe("pt-BR");
    expect(cleanLocaleCode("ZH-hans")).toBe("zh-Hans");
    expect(cleanLocaleCode("de")).toBe("de");
    expect(cleanLocaleCode("pt_BR")).toBe("pt_BR");
    expect(cleanLocaleCode("fr/ca")).toBeNull();
    expect(cleanLocaleCode("")).toBeNull();
  });

  it("names a language, falling back to the code", () => {
    expect(localeName("de")).toBe("German");
    expect(localeName("pt-BR")).toBe("Brazilian Portuguese");
    expect(localeName("pt_BR")).toBe("pt_BR");
  });

  it("every suggested language is a valid, canonical, distinct code", () => {
    for (const code of SUGGESTED_LOCALES) expect(cleanLocaleCode(code)).toBe(code);
    expect(new Set(SUGGESTED_LOCALES).size).toBe(SUGGESTED_LOCALES.length);
  });
});
