import { toTextElementId } from "./elements";
import { isFeatureGraphic } from "./layouts";
import { directText, fallbackLocale } from "./locale";
import type { Device, LocalizedText, Slide, TextElementId } from "./types";

type CopyKey = "label" | "headline" | TextElementId;

type Field = { key: CopyKey; name: string; text: LocalizedText };

/** Only the editable copy actually rendered on this screen. */
export function translationFields(slide: Slide, device: Device): Field[] {
  if (isFeatureGraphic(slide, device)) return [{ key: "headline", name: "Tagline", text: slide.headline }];
  return [
    { key: "label", name: "Label", text: slide.label },
    { key: "headline", name: "Headline", text: slide.headline },
    ...(slide.textElements || []).map((element, index) => ({
      key: toTextElementId(element.id),
      name: `Overlay ${index + 1}`,
      text: element.text,
    })),
  ];
}

/** An intentionally empty field in every language has nothing to translate. */
export function translationFor(text: LocalizedText, locale: string) {
  const source = fallbackLocale(text, locale);
  const value = directText(text, locale);
  return { source, value, missing: !value && !!source };
}
