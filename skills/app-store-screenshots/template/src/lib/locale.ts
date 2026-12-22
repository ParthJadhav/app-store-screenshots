import type { LocalizedText } from "./types";

export const DEFAULT_LOCALE = "en";

/** The language the canvas uses when the active language has no copy. */
export function fallbackLocale(field: LocalizedText, locale: string): string | undefined {
  if (locale !== DEFAULT_LOCALE && field[DEFAULT_LOCALE]) return DEFAULT_LOCALE;
  return Object.keys(field).find((code) => code !== locale && field[code]);
}

/** The language a project's placeholder copy is written in: English if the project has it. */
export function sourceLocale(locales: string[]): string {
  return locales.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : (locales[0] ?? DEFAULT_LOCALE);
}

/** Read only explicit copy, including for codes that match object properties. */
export function directText(field: LocalizedText, locale: string): string {
  return Object.hasOwn(field, locale) ? field[locale] || "" : "";
}

export function pickText(field: LocalizedText | undefined, locale: string): string {
  if (!field) return "";
  const direct = directText(field, locale);
  if (direct) return direct;
  const source = fallbackLocale(field, locale);
  return source ? field[source] || "" : "";
}

// Replace `{locale}` placeholders in a screenshot path. Data URLs and empty
// strings pass through unchanged.
export function resolveScreenshot(path: string | undefined, locale: string): string {
  if (!path) return "";
  if (path.startsWith("data:")) return path;
  if (!path.includes("{locale}")) return path;
  return path.replace(/\{locale\}/g, locale);
}

// Convert legacy `string` headline/label fields to the per-locale shape. Safe
// to call on already-migrated data.
export function coerceLocalized(value: unknown): LocalizedText {
  if (typeof value === "string") return { [DEFAULT_LOCALE]: value };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value).filter(([, text]) => typeof text === "string"));
  }
  return {};
}

// Set or clear the value for `locale` on a localized field. Empty values delete
// the key so the persisted JSON stays free of "" placeholders.
export function writeLocalized(
  field: LocalizedText | undefined,
  locale: string,
  value: string,
): LocalizedText {
  const next: LocalizedText = { ...(field || {}) };
  if (value.length === 0) delete next[locale];
  else next[locale] = value;
  return next;
}

// Locale codes become folder names in the export, so nothing path-like.
const LOCALE_CODE = /^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$/;

export function isLocaleCode(value: unknown): value is string {
  return typeof value === "string" && value.length <= 35 && LOCALE_CODE.test(value);
}

/**
 * A typed locale code in its usual spelling ("pt-br" → "pt-BR"), or null if it
 * can't be one. Codes Intl doesn't know ("pt_BR") are kept as typed.
 */
export function cleanLocaleCode(input: string): string | null {
  const code = input.trim();
  if (!isLocaleCode(code)) return null;
  try {
    return Intl.getCanonicalLocales(code)[0] ?? code;
  } catch {
    return code;
  }
}

/** "German", "Brazilian Portuguese"; the code itself when there is no name for it. */
export function localeName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
}

/** Languages offered when adding one; any other valid code can be typed. */
export const SUGGESTED_LOCALES = [
  "en", "en-GB", "de", "fr", "fr-CA", "es", "es-MX", "it", "pt-BR", "pt-PT", "nl", "sv", "da", "nb", "fi", "pl", "cs",
  "tr", "uk", "ru", "el", "he", "ar", "hi", "id", "ms", "th", "vi", "ja", "ko", "zh-Hans", "zh-Hant",
] as const;
