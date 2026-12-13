import type { LocalizedText } from "./types";

export const DEFAULT_LOCALE = "en";

// Read the value for `locale` from a localized field. Falls back to en, then to
// the first locale that has a non-empty value, then to empty string. Used by
// the canvas/preview/thumb so switching to a locale the user hasn't filled in
// shows the source copy instead of blanks.
export function pickText(field: LocalizedText | undefined, locale: string): string {
  if (!field) return "";
  const direct = field[locale];
  if (direct && direct.length) return direct;
  const en = field[DEFAULT_LOCALE];
  if (en && en.length) return en;
  for (const k of Object.keys(field)) {
    const v = field[k];
    if (v && v.length) return v;
  }
  return "";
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
