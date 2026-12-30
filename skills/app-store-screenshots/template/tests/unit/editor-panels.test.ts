import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Inspector } from "@/components/editor/inspector";
import { ScreenshotPicker } from "@/components/editor/screenshot-picker";
import { Sidebar } from "@/components/editor/sidebar";
import { SlideThumb } from "@/components/editor/slide-thumb";
import { Toolbar } from "@/components/editor/toolbar";
import { THEMES } from "@/lib/constants";
import { toTextElementId } from "@/lib/elements";
import type { Device, Slide } from "@/lib/types";

const noop = () => {};
const theme = Object.values(THEMES)[0];
const slide = (patch: Partial<Slide> = {}): Slide => ({
  id: "one", layout: "two-devices", screenshot: "", label: { en: "FEATURE" }, headline: { en: "Sell one \n idea per slide." }, ...patch,
});
/** What the markup reads as, without its tags. */
const words = (html: string) => html.replace(/<[^>]*>/g, "");

const inspector = (props: Partial<ComponentProps<typeof Inspector>> = {}) => renderToStaticMarkup(createElement(Inspector, {
  slide: slide(), device: "iphone", orientation: "portrait", theme, locale: "en", selectedElementId: null,
  onAppIconChange: noop, onRemoveElement: noop, onChange: noop, onUpdate: noop, onSelectElement: noop,
  onAlignElement: noop, onDuplicateElement: noop, ...props,
}));

describe("Screen settings", () => {
  it("asks for the screenshots straight after the layout", () => {
    const text = words(inspector());
    const order = ["Layout", "Front device screenshot", "Back device screenshot", "Background", "Headline", "Text size", "Magnifier", "Elements"];
    const found = order.map((name) => text.indexOf(name));
    expect(found).not.toContain(-1);
    expect(found).toEqual([...found].sort((a, b) => a - b));
  });

  it("offers a device before the background when the screen has none", () => {
    const text = words(inspector({ slide: slide({ layout: "no-device" }) }));
    expect(text.indexOf("Add device")).toBeGreaterThan(-1);
    expect(text.indexOf("Add device")).toBeLessThan(text.indexOf("Background"));
  });

  it("shows how to select an element only while none is selected", () => {
    const hint = "Select an element on the canvas";
    const textElements = [{ id: "t", text: { en: "Extra" }, transform: { x: 0, y: 0, width: 100, height: 50 } }];
    expect(words(inspector())).toContain(hint);
    const selected = inspector({ slide: slide({ textElements }), selectedElementId: toTextElementId("t") });
    expect(words(selected)).not.toContain(hint);
    expect(selected).toContain('aria-label="Overlay text"');
  });
});

describe("Screens list", () => {
  const list = (slides: Slide[]) => renderToStaticMarkup(createElement(Sidebar, {
    slides, finder: null, activeId: "one", device: "iphone", orientation: "portrait", theme, locale: "en", connectedCanvas: false,
    onReorder: noop, onSelect: noop, onDelete: noop, onDuplicate: noop, onAdd: noop, onImport: noop, onCancelImport: noop, progress: null,
  }));

  it("shows the whole headline, and still names the row by its screen number and layout", () => {
    const row = /<button[^>]*aria-current="true".*?<\/button>/s.exec(list([slide()]))![0];
    // The thumbnail is hidden from assistive technology; the name is the text after it.
    expect(words(row)).toMatch(/Screen 1 · Two devicesSell one idea per slide\.FEATURE$/);
  });

  const headlineLines = (device: Device, compact: boolean, patch: Partial<Slide> = {}) => {
    const one = slide(patch);
    const html = renderToStaticMarkup(createElement(SlideThumb, {
      slide: one, slides: [one], index: 0, active: true, compact, device, orientation: "portrait", theme, locale: "en",
      connectedCanvas: false, preview: false, onSelect: noop, onDelete: noop, onDuplicate: noop,
    }));
    const classes = /<span class="([^"]*)">Sell one idea per slide\.<\/span>/.exec(html)![1].split(" ");
    return classes.includes("truncate") ? 1 : classes.includes("line-clamp-2") ? 2 : 0;
  };

  it("gives the headline two lines, in the list and in the horizontal strip", () => {
    expect(headlineLines("iphone", false)).toBe(2);
    expect(headlineLines("iphone", true)).toBe(2);
    expect(headlineLines("mac", true)).toBe(2);
  });

  it("keeps rows with a landscape thumbnail from growing: one line beside a label, two without", () => {
    expect(headlineLines("mac", false)).toBe(1);
    expect(headlineLines("mac", false, { label: { en: "" } })).toBe(2);
  });

  it("calls a blank headline Untitled", () => {
    expect(list([slide({ headline: { en: " \n " } })])).toContain("Untitled");
  });
});

describe("screenshot picker", () => {
  const picker = (value: string) => renderToStaticMarkup(createElement(ScreenshotPicker, { value, onChange: noop }));

  it("says what to do when empty and keeps the full path of a chosen file in reach", () => {
    expect(words(picker(""))).toBe("Drop an imagePick");
    expect(picker("/screenshots/en/long/home.png")).toContain('title="/screenshots/en/long/home.png"');
    expect(picker("data:image/png;base64,AAAA")).not.toContain('title="data:');
  });
});

describe("toolbar", () => {
  /** The window width from which every control shares one row. */
  const oneRowFrom = (device: Device, locales = ["en"]) => {
    const html = renderToStaticMarkup(createElement(Toolbar, {
      appName: "My App", setAppName: noop, themeId: theme.id, setThemeId: noop, connectedCanvas: true, setConnectedCanvas: noop,
      scene: undefined, setScene: noop, onOpenStyleLab: noop, fontId: "template-default", setFontId: noop, setImportedFont: noop,
      locale: "en", setLocale: noop, locales, onReviewTranslations: noop, onAddLocale: noop, onRemoveLocale: noop,
      device, setDevice: noop, orientation: "portrait", setOrientation: noop, onExport: noop, onResetAll: noop, onResetDevice: noop,
      onUndo: noop, onRedo: noop, canUndo: false, canRedo: false, savedAt: null, saveError: null, conflict: false,
      onResolveConflict: noop, busy: false, appearance: "system", setAppearance: noop,
    }));
    return Number(/md:max-\[(\d+)px\]:order-last/.exec(html)![1]);
  };

  it("stays on one row at 1280 px when there is no device picker", () => {
    expect(oneRowFrom("mac")).toBeLessThanOrEqual(1280);
    expect(oneRowFrom("mac", ["en", "de"])).toBeLessThanOrEqual(1280);
  });

  it("splits sooner when a device picker, languages or orientation need the room", () => {
    expect(oneRowFrom("iphone")).toBeGreaterThan(oneRowFrom("mac"));
    expect(oneRowFrom("iphone", ["en", "de"])).toBeGreaterThan(oneRowFrom("iphone"));
    expect(oneRowFrom("android-7")).toBeGreaterThan(oneRowFrom("android"));
  });
});
