// The project file's schema: what a valid app-store-screenshots.json looks like
// (checked by the API before writing and by the editor on load) and how an
// older or hand-edited project is brought up to the current schema on load.
// Older projects stay visually stable until they explicitly opt into
// connected canvas.
import * as z from "zod/mini";
import { DEFAULT_SCREENSHOT_FONT_ID, PROJECT_SCHEMA_VERSION, SCREENSHOT_FONTS, fontAvailable } from "./constants";
import { cleanHexColor } from "./clean-hex-color";
import { DEFAULT_PROJECT, starterDecks } from "./defaults";
import { isDevice, validOrientation } from "./devices";
import { isBuiltInElementId } from "./elements";
import { isLayout } from "./layouts";
import { coerceLocalized, isLocaleCode } from "./locale";
import { cleanCallout, cleanLook, cleanScene } from "./scene";
import { cleanTypography } from "./typography";
import { cleanImportedFont } from "./uploaded-assets";
import type { Device, ElementTransform, ImageElement, ImportedFont, Look, ProjectState, ScreenshotFontId, Slide, TextElement } from "./types";
import { isRecord as record, sameJson } from "./utils";

// --- Validation -------------------------------------------------------------
// Each schema carries the exact sentence the API answers with (and the editor
// shows when a file won't load). Sentences about a deck start where the device
// name ends: projectValidationError() puts the device in front.
// `zod/mini` because this module is also bundled into the editor: it is a
// fraction of the size of full zod, at the cost of z.optional(...) wrappers.

const finite = (error: string) => z.number({ error });
const positive = (error: string) => finite(error).check(z.gt(0, { error }));
const text = (error: string) => z.string({ error });

/** Copy is legacy plain text or one string per locale. */
const copy = (error: string) => z.optional(z.union([z.string(), z.record(z.string(), z.string())], { error }));

const transform = (error: string) =>
  z.looseObject(
    {
      x: finite(error),
      y: finite(error),
      width: positive(error),
      height: positive(error),
      rotation: z.optional(finite(error)),
      zIndex: z.optional(finite(error)),
    },
    { error },
  );

/** A list of objects that each have their own non-empty `id`, plus `shape`. */
const identified = <Shape extends z.core.$ZodLooseShape>(notAList: string, badIds: string, shape: Shape) =>
  z
    .array(
      z.looseObject({ id: text(badIds).check(z.refine((id) => !!id.trim(), { error: badIds })), ...shape }, { error: badIds }),
      { error: notAList },
    )
    .check(z.refine((items) => new Set(items.map((item) => item.id)).size === items.length, { error: badIds }));

const overlays = <Shape extends z.core.$ZodLooseShape>(key: "textElements" | "imageElements", shape: Shape) =>
  z.optional(
    identified(`: ${key} must be an array`, `: ${key} must have unique non-empty ids`, {
      transform: transform(`: invalid ${key} transform`),
      ...shape,
    }),
  );

const COPY = ": copy must be text or a locale-to-text object";
// Missing or out-of-range magnifier values are defaulted and clamped on load.
const CALLOUT = ": invalid callout";
const TRANSFORM = ": invalid element transform";
const TEXT = ": invalid text element";

const deck = identified(" deck must be an array", " screens must have unique non-empty ids", {
  layout: z.custom<string>(isLayout, { error: ": unknown screen layout" }),
  screenshot: z.optional(text(": screenshot must be a string")),
  screenshotSecondary: z.optional(text(": screenshotSecondary must be a string")),
  label: copy(COPY),
  headline: copy(COPY),
  inverted: z.optional(z.boolean({ error: ": inverted must be a boolean" })),
  callout: z.optional(
    z.looseObject(
      { focusX: z.optional(finite(CALLOUT)), focusY: z.optional(finite(CALLOUT)), zoom: z.optional(finite(CALLOUT)) },
      { error: CALLOUT },
    ),
  ),
  layoutZ: z.optional(
    z.record(z.string().check(z.refine(isBuiltInElementId, { error: TRANSFORM })), finite(TRANSFORM), { error: TRANSFORM }),
  ),
  transforms: z.optional(
    z.record(z.string().check(z.refine(isBuiltInElementId, { error: TRANSFORM })), transform(TRANSFORM), { error: TRANSFORM }),
  ),
  textElements: overlays("textElements", {
    text: copy(TEXT),
    fontSize: z.optional(positive(TEXT)),
    fontWeight: z.optional(positive(TEXT)),
  }),
  imageElements: overlays("imageElements", { src: text(": image src must be a string") }),
});

const SCHEMA_VERSION = "Unsupported project schema version";
const LOCALES = "locales must be a list of unique locale codes";
const LOOKS = "savedLooks must be a list of looks";

const settings = z.looseObject({
  schemaVersion: z.optional(
    z.int({ error: SCHEMA_VERSION }).check(z.gte(1, { error: SCHEMA_VERSION }), z.lte(PROJECT_SCHEMA_VERSION, { error: SCHEMA_VERSION })),
  ),
  connectedCanvas: z.optional(z.boolean({ error: "connectedCanvas must be a boolean" })),
  appName: z.optional(text("appName must be a string")),
  themeId: z.optional(text("themeId must be a string")),
  locale: z.optional(text("locale must be a string")),
  appIcon: z.optional(text("appIcon must be a string")),
  device: z.optional(z.custom<string>(isDevice, { error: "Unknown project device" })),
  orientation: z.optional(z.enum(["portrait", "landscape"], { error: "Unknown project orientation" })),
  tabletOrientation: z.optional(z.enum(["portrait", "landscape"], { error: "Unknown tablet orientation" })),
  locales: z.optional(
    z
      .array(z.custom<string>(isLocaleCode, { error: LOCALES }), { error: LOCALES })
      .check(z.refine((locales) => new Set(locales).size === locales.length, { error: LOCALES })),
  ),
  scene: z.optional(z.record(z.string(), z.unknown(), { error: "scene must be an object" })),
  savedLooks: z.optional(z.array(z.record(z.string(), z.unknown(), { error: LOOKS }), { error: LOOKS })),
});

const firstProblem = (schema: z.ZodMiniType, value: unknown): string | null => {
  const result = schema.safeParse(value);
  return result.success ? null : result.error.issues[0].message;
};

// Older builds seeded these decks in every project. Move them out of the
// editable collection on read only. POST still rejects unsupported targets.
const retiredDecks = new Set(["harmony-phone", "harmony-landscape"]);

export function archiveRetiredDecks(value: unknown): unknown {
  if (!record(value) || !record(value.slidesByDevice)) return value;
  const entries = Object.entries(value.slidesByDevice);
  const retired = entries.filter(([key]) => retiredDecks.has(key));
  if (!retired.length) return value;
  const active = entries.filter(([key]) => !retiredDecks.has(key));
  const needsFallback = typeof value.device === "string" && retiredDecks.has(value.device);
  const fallback = active.find(([key, slides]) => isDevice(key) && Array.isArray(slides) && slides.length)?.[0];
  return {
    ...value,
    ...(needsFallback ? { device: fallback ?? DEFAULT_PROJECT.device, orientation: "portrait" } : {}),
    slidesByDevice: Object.fromEntries(active),
    archivedDecks: {
      ...(record(value.archivedDecks) ? value.archivedDecks : {}),
      ...Object.fromEntries(retired),
    },
  };
}

/** Reject malformed generated/edited JSON before it can crash or overwrite a deck. */
export function projectValidationError(value: unknown): string | null {
  if (!record(value) || !record(value.slidesByDevice)) return "Project must contain a slidesByDevice object";
  const settingsProblem = firstProblem(settings, value);
  if (settingsProblem) return settingsProblem;
  for (const [device, slides] of Object.entries(value.slidesByDevice)) {
    if (!isDevice(device)) return `Unknown deck device: ${device}`;
    const deckProblem = firstProblem(deck, slides);
    if (deckProblem) return device + deckProblem;
  }
  return null;
}

function cleanTransform(value: unknown): ElementTransform | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<ElementTransform>;
  const required = [raw.x, raw.y, raw.width, raw.height];
  if (!required.every((n) => typeof n === "number" && Number.isFinite(n))) return undefined;
  return {
    x: raw.x!,
    y: raw.y!,
    width: Math.max(1, raw.width!),
    height: Math.max(1, raw.height!),
    ...(typeof raw.rotation === "number" && Number.isFinite(raw.rotation)
      ? { rotation: raw.rotation }
      : {}),
    ...(typeof raw.zIndex === "number" && Number.isFinite(raw.zIndex)
      ? { zIndex: raw.zIndex }
      : {}),
  };
}

function cleanTextElement(value: unknown): TextElement | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<TextElement>;
  if (typeof raw.id !== "string" || !raw.id.trim()) return undefined;
  const transform = cleanTransform(raw.transform);
  if (!transform) return undefined;
  return {
    id: raw.id,
    text: coerceLocalized(raw.text as unknown),
    transform,
    ...(typeof raw.fontSize === "number" && Number.isFinite(raw.fontSize)
      ? { fontSize: raw.fontSize }
      : {}),
    ...(typeof raw.fontWeight === "number" && Number.isFinite(raw.fontWeight)
      ? { fontWeight: raw.fontWeight }
      : {}),
    ...(typeof raw.color === "string" ? { color: raw.color } : {}),
    ...(raw.align === "left" || raw.align === "center" || raw.align === "right"
      ? { align: raw.align }
      : {}),
  };
}

function cleanImageElement(value: unknown): ImageElement | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<ImageElement>;
  if (typeof raw.id !== "string" || !raw.id.trim() || typeof raw.src !== "string") return undefined;
  const transform = cleanTransform(raw.transform);
  if (!transform) return undefined;
  return {
    id: raw.id,
    src: raw.src,
    transform,
    ...(raw.fit === "cover" || raw.fit === "contain" ? { fit: raw.fit } : {}),
    ...(raw.fade &&
    typeof raw.fade === "object" &&
    ["top", "bottom", "left", "right"].includes(raw.fade.edge as string) &&
    typeof raw.fade.amount === "number" &&
    Number.isFinite(raw.fade.amount)
      ? {
          fade: {
            edge: raw.fade.edge,
            amount: Math.max(0, Math.min(100, raw.fade.amount)),
          },
        }
      : {}),
  };
}

// Early builds had a "Classic Serif" that rendered exactly like Georgia.
const LEGACY_FONT_IDS: Record<string, ScreenshotFontId> = { "classic-serif": "template-serif" };

function cleanFontId(value: unknown, importedFont: ImportedFont | undefined): ScreenshotFontId {
  if (typeof value !== "string") return DEFAULT_SCREENSHOT_FONT_ID;
  const id = LEGACY_FONT_IDS[value] ?? value;
  if (!Object.hasOwn(SCREENSHOT_FONTS, id)) return DEFAULT_SCREENSHOT_FONT_ID;
  return fontAvailable(id as ScreenshotFontId, importedFont) ? (id as ScreenshotFontId) : DEFAULT_SCREENSHOT_FONT_ID;
}

function migrateSlide(slide: Slide): Slide {
  const backgroundColor = cleanHexColor(slide.backgroundColor);
  const transforms = slide.transforms
    ? Object.fromEntries(
        Object.entries(slide.transforms)
          .map(([id, transform]) => [id, cleanTransform(transform)])
          .filter((entry): entry is [string, ElementTransform] => !!entry[1]),
      )
    : undefined;
  const textElements = Array.isArray(slide.textElements)
    ? slide.textElements.map(cleanTextElement).filter((t): t is TextElement => !!t)
    : undefined;
  const imageElements = Array.isArray(slide.imageElements)
    ? slide.imageElements.map(cleanImageElement).filter((image): image is ImageElement => !!image)
    : undefined;
  const callout = cleanCallout(slide.callout);

  return {
    ...slide,
    label: coerceLocalized(slide.label as unknown),
    headline: coerceLocalized(slide.headline as unknown),
    typography: cleanTypography(slide.typography),
    ...(backgroundColor ? { backgroundColor } : { backgroundColor: undefined }),
    ...(transforms && Object.keys(transforms).length > 0 ? { transforms } : { transforms: undefined }),
    ...(textElements && textElements.length > 0 ? { textElements } : { textElements: undefined }),
    ...(imageElements && imageElements.length > 0 ? { imageElements } : { imageElements: undefined }),
    ...(callout ? { callout } : { callout: undefined }),
  };
}

/** A loaded project in the current schema, with defaults filled in. Throws if it fails validation. */
export function normalizeProject(input: Partial<ProjectState>): ProjectState {
  const parsed = archiveRetiredDecks(input) as Partial<ProjectState>;
  const validationError = projectValidationError(parsed);
  if (validationError) throw new Error(validationError);
  const connectedCanvas =
    typeof parsed.connectedCanvas === "boolean"
      ? parsed.connectedCanvas
      : false;
  const themeId =
    typeof parsed.themeId === "string" && parsed.themeId.trim()
      ? parsed.themeId
      : DEFAULT_PROJECT.themeId;
  const importedFont = cleanImportedFont(parsed.importedFont);
  const scene = cleanScene(parsed.scene);
  const savedLooks = Array.isArray(parsed.savedLooks)
    ? parsed.savedLooks.map(cleanLook).filter((look): look is Look => !!look)
    : [];
  const fontId = cleanFontId(parsed.fontId, importedFont);
  const slidesByDevice = parsed.slidesByDevice
    ? Object.fromEntries(
        Object.entries(parsed.slidesByDevice).map(([device, slides]) => [
          device,
          Array.isArray(slides)
            ? slides.map((slide) => {
                const migrated = migrateSlide(slide as Slide);
                // The Play Store banner deck only has one layout. Normalising
                // here (not while editing) keeps it out of undo history.
                return device === "feature-graphic" && migrated.layout !== "feature-graphic"
                  ? { ...migrated, layout: "feature-graphic" as const, transforms: undefined, screenshotSecondary: undefined }
                  : migrated;
              })
            : [],
        ]),
      )
    : {};
  const merged: ProjectState = {
    ...DEFAULT_PROJECT,
    ...parsed,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    themeId,
    fontId,
    ...(importedFont ? { importedFont } : { importedFont: undefined }),
    ...(scene ? { scene } : { scene: undefined }),
    ...(savedLooks.length > 0 ? { savedLooks } : { savedLooks: undefined }),
    connectedCanvas,
    slidesByDevice: {
      ...starterDecks(parsed.locales?.length ? parsed.locales : DEFAULT_PROJECT.locales),
      ...slidesByDevice,
    } as ProjectState["slidesByDevice"],
  };
  merged.orientation = validOrientation(merged.device, merged.orientation);
  // Clamp the active locale into the project's locale list so a stale
  // `locale` (e.g. from a project that dropped languages) doesn't show blank.
  if (!merged.locales || merged.locales.length === 0) {
    merged.locales = [...DEFAULT_PROJECT.locales];
  }
  if (!merged.locales.includes(merged.locale)) {
    merged.locale = merged.locales[0];
  }
  return merged;
}

function withDecks(state: ProjectState, keep: (device: string) => boolean): ProjectState {
  const decks = Object.entries(state.slidesByDevice).filter(([device]) => keep(device));
  return { ...state, slidesByDevice: Object.fromEntries(decks) as ProjectState["slidesByDevice"] };
}

/**
 * A project file as the editor opens it. `upgrade` is what to write back when
 * reading changed something (an older format, a repaired value), or null when
 * the file is current. A deck the file leaves out is not a change, and the
 * decks it holds stay in it: nobody has edited anything yet.
 */
export function openProject(file: Partial<ProjectState>): { state: ProjectState; upgrade: ProjectState | null } {
  const state = normalizeProject(file);
  const held = withDecks(state, (device) => Object.hasOwn(file.slidesByDevice!, device));
  return { state, upgrade: sameJson(held, file) ? null : held };
}

/**
 * The project as it is saved: without the starter decks nobody has touched,
 * except the open one. Only a deck that loading would bring back exactly as it
 * is, language included, is left out. Its screen ids don't count: starter
 * screens get new ones every session.
 */
export function withoutStarterDecks(state: ProjectState): ProjectState {
  const starters = starterDecks(state.locales);
  const content = (slides?: Slide[]) => slides?.map((slide) => ({ ...slide, id: undefined }));
  return withDecks(
    state,
    (device) => device === state.device || !sameJson(content(state.slidesByDevice[device as Device]), content(starters[device as Device])),
  );
}
