import { describe, expect, it } from "vitest";
import { copySlide, openDevice, updateDeck, updateSlide, withElementTransform, withLocale, withoutElement, withoutLocale } from "../../src/lib/deck";
import { historyStep, sameGroup } from "../../src/lib/history";
import { pickText } from "../../src/lib/locale";
import { DEFAULT_PROJECT, newSlide, starterSlides } from "../../src/lib/defaults";
import type { ProjectState, Slide } from "../../src/lib/types";

const slide = (id: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  layout: "hero",
  label: { en: "LABEL" },
  headline: { en: "Headline" },
  screenshot: "/screenshots/a.png",
  ...extra,
});

const project = (slides: Slide[]): ProjectState => ({
  ...DEFAULT_PROJECT,
  device: "iphone",
  slidesByDevice: { ...DEFAULT_PROJECT.slidesByDevice, iphone: slides },
});

describe("explicit history targets", () => {
  const state = project([slide("a"), slide("b")]);
  it("keeps both targets through navigation and repeated undo/redo", () => {
    const current = { ...project([slide("a"), slide("b"), slide("c"), slide("d")]), device: "android" as const };
    const back = historyStep({ state, screen: { undo: "a", redo: "c" } }, current, "undo");
    expect(back.id).toBe("a");
    const forward = historyStep(back.reverse, back.next, "redo");
    expect(forward.next.device).toBe("iphone");
    expect(forward.id).toBe("c");
    expect(historyStep(forward.reverse, forward.next, "undo").id).toBe("a");
  });

  it("distinguishes no navigation from returning to an empty deck", () => {
    expect(historyStep({ state }, state, "undo").id).toBeUndefined();
    expect(historyStep({ state: project([]), screen: { undo: null, redo: "a" } }, state, "undo").id).toBeNull();
  });

  it("groups only matching fields on the same screen", () => {
    const entry = { state, screen: "a", editKey: "image" };
    expect(sameGroup(entry, "a", "image")).toBe(true);
    expect(sameGroup(entry, "b", "image")).toBe(false);
    expect(sameGroup(entry, "a", "headline")).toBe(false);
    expect(sameGroup({ state })).toBe(false);
  });

  it("keeps saved looks outside deck undo but restores them on disk rollback", () => {
    const current = { ...state, savedLooks: [] };
    expect(historyStep({ state }, current, "undo").next.savedLooks).toBe(current.savedLooks);
    expect(historyStep({ state, diskLoad: true }, current, "undo").next.savedLooks).toBe(state.savedLooks);
  });
});

describe("openDevice", () => {
  const tablet = (orientation: ProjectState["orientation"]): ProjectState => ({ ...project([slide("a")]), device: "android-7", orientation });

  it("returns to a tablet in the orientation chosen for it", () => {
    const phone = openDevice(tablet("landscape"), "iphone");
    expect(phone.device).toBe("iphone");
    expect(phone.orientation).toBe("portrait");
    // Both tablets share one orientation.
    expect(openDevice(phone, "android-7").orientation).toBe("landscape");
    expect(openDevice(phone, "android-10").orientation).toBe("landscape");
    expect(openDevice(tablet("landscape"), "android-10").orientation).toBe("landscape");
    // Any number of other devices in between makes no difference.
    expect(openDevice(openDevice(phone, "mac"), "android-10").orientation).toBe("landscape");
  });

  it("does not turn a portrait tablet when a landscape Duo deck is opened", () => {
    const duo = openDevice(tablet("portrait"), "duo-inner-landscape");
    expect(duo.orientation).toBe("landscape");
    expect(openDevice(duo, "android-7").orientation).toBe("portrait");
    // A file from before the tablet orientation was stored opens its tablets in portrait.
    const older: ProjectState = { ...project([slide("a")]), device: "duo-outer-landscape", orientation: "landscape" };
    expect(openDevice(older, "android-10").orientation).toBe("portrait");
  });

  it("follows the latest choice made on a tablet", () => {
    const back = openDevice(openDevice(tablet("landscape"), "iphone"), "android-7");
    const turned: ProjectState = { ...back, orientation: "portrait" };
    expect(openDevice(openDevice(turned, "iphone"), "android-7").orientation).toBe("portrait");
  });

  it("undoing and redoing an edit on another device keeps the tablet's orientation", () => {
    const before = openDevice(tablet("portrait"), "iphone");
    const edited = updateSlide(before, "a", () => ({ inverted: true }));
    const turned: ProjectState = { ...openDevice(edited, "android-7"), orientation: "landscape" };
    const back = historyStep({ state: before, screen: "a" }, turned, "undo");
    expect([back.next.device, back.next.orientation]).toEqual(["iphone", "portrait"]);
    expect(openDevice(back.next, "android-7").orientation).toBe("landscape");
    const forward = historyStep(back.reverse, back.next, "redo");
    expect([forward.next.device, forward.next.orientation]).toEqual(["iphone", "portrait"]);
    expect(openDevice(forward.next, "android-7").orientation).toBe("landscape");
  });

  it("undoing a tablet edit returns to the orientation it was made in", () => {
    const phone = openDevice({ ...tablet("landscape"), orientation: "portrait" }, "iphone");
    const { next } = historyStep({ state: tablet("landscape"), screen: "a" }, phone, "undo");
    expect([next.device, next.orientation]).toEqual(["android-7", "landscape"]);
    expect(openDevice(openDevice(next, "iphone"), "android-7").orientation).toBe("landscape");
  });

  it("undoing a load from disk restores that project's tablet orientation", () => {
    const loaded = openDevice(tablet("portrait"), "iphone");
    const { next } = historyStep({ state: openDevice(tablet("landscape"), "iphone"), diskLoad: true }, loaded, "undo");
    expect(openDevice(next, "android-7").orientation).toBe("landscape");
  });
});

describe("updateSlide", () => {
  it("changes only the target screen and keeps every other screen's identity", () => {
    const a = slide("a");
    const b = slide("b");
    const state = project([a, b]);
    const next = updateSlide(state, "b", () => ({ inverted: true }));
    // The canvas memoises per screen on identity, so an untouched screen must be the same object.
    expect(next.slidesByDevice.iphone[0]).toBe(a);
    expect(next.slidesByDevice.iphone[1]).toEqual({ ...b, inverted: true });
    expect(next.slidesByDevice.android).toBe(state.slidesByDevice.android);
    expect(state.slidesByDevice.iphone[1]).toBe(b);
  });
});

describe("updateDeck", () => {
  it("replaces one deck without touching the project it was given", () => {
    const state = project([slide("a")]);
    const next = updateDeck(state, "iphone", (slides) => [...slides, slide("b")]);
    expect(next.slidesByDevice.iphone.map((s) => s.id)).toEqual(["a", "b"]);
    expect(state.slidesByDevice.iphone).toHaveLength(1);
  });
});

describe("copySlide", () => {
  it("gives the copy and its elements fresh ids and independent data", () => {
    const original = slide("a", {
      transforms: { device: { x: 1, y: 2, width: 3, height: 4 } },
      textElements: [{ id: "t1", text: { en: "Hi" }, transform: { x: 0, y: 0, width: 10, height: 10 } }],
      imageElements: [{ id: "i1", src: "/x.png", transform: { x: 0, y: 0, width: 10, height: 10 } }],
    });
    const copy = copySlide(original);
    expect(copy.id).not.toBe("a");
    expect(copy.textElements![0].id).not.toBe("t1");
    expect(copy.imageElements![0].id).not.toBe("i1");
    expect(copy.headline).toEqual(original.headline);
    expect(copy.headline).not.toBe(original.headline);
    expect(copy.transforms!.device).toEqual(original.transforms!.device);
    expect(copy.transforms!.device).not.toBe(original.transforms!.device);
    expect(copy.textElements![0].transform).not.toBe(original.textElements![0].transform);
  });
});

describe("withElementTransform", () => {
  const t = { x: 5, y: 6, width: 7, height: 8, rotation: 9 };

  it("stores built-in placements under transforms", () => {
    expect(withElementTransform(slide("a"), "device", t).transforms).toEqual({ device: t });
  });

  it("moves the matching text or image element only", () => {
    const base = slide("a", {
      textElements: [
        { id: "t1", text: {}, transform: { x: 0, y: 0, width: 1, height: 1 } },
        { id: "t2", text: {}, transform: { x: 0, y: 0, width: 1, height: 1 } },
      ],
      imageElements: [{ id: "i1", src: "", transform: { x: 0, y: 0, width: 1, height: 1 } }],
    });
    const moved = withElementTransform(base, "text:t2", t);
    expect(moved.textElements![0]).toBe(base.textElements![0]);
    expect(moved.textElements![1].transform).toBe(t);
    expect(withElementTransform(base, "image:i1", t).imageElements![0].transform).toBe(t);
  });
});

describe("withoutElement", () => {
  const transform = { x: 0, y: 0, width: 1, height: 1 };
  const text = { id: "t1", text: {}, transform };
  const image = { id: "i1", src: "/logo.png", transform };

  it("clears the field when removing the last text or image element", () => {
    const base = slide("a", { textElements: [text], imageElements: [image] });
    expect(withoutElement(base, "text:t1", "iphone", "portrait")).toStrictEqual({ textElements: undefined });
    expect(withoutElement(base, "image:i1", "iphone", "portrait")).toStrictEqual({ imageElements: undefined });
  });

  it("keeps the other overlays when removing one of several elements", () => {
    const base = slide("a", {
      textElements: [text, { ...text, id: "t2" }],
      imageElements: [image, { ...image, id: "i2" }],
    });
    expect(withoutElement(base, "text:t2", "iphone", "portrait")).toStrictEqual({ textElements: [text] });
    expect(withoutElement(base, "image:i2", "iphone", "portrait")).toStrictEqual({ imageElements: [image] });
  });

  it("drops the magnifier along with its placement", () => {
    const base = slide("a", {
      callout: { focusX: 0.5, focusY: 0.5, zoom: 2, shape: "circle" },
      layoutZ: { callout: 1, caption: 3 },
      transforms: { callout: { x: 0, y: 0, width: 10, height: 10 }, device: { x: 1, y: 1, width: 10, height: 20 } },
    });
    const patch = withoutElement(base, "callout", "iphone", "portrait");
    expect(patch.callout).toBeUndefined();
    expect(patch.layoutZ).toEqual({ caption: 3 });
    expect(patch.transforms).toEqual({ device: base.transforms!.device });
  });

  it("turns a two-device screen back into a single hero device when the back one goes", () => {
    const base = slide("a", { layout: "two-devices", screenshotSecondary: "/screenshots/b.png" });
    expect(withoutElement(base, "deviceSecondary", "iphone", "portrait")).toMatchObject({ layout: "hero", screenshotSecondary: undefined });
  });

  it("promotes the back capture when the front device of a pair is removed", () => {
    const base = slide("a", { layout: "two-devices", screenshotSecondary: "/screenshots/b.png" });
    expect(withoutElement(base, "device", "iphone", "portrait")).toMatchObject({ layout: "hero", screenshot: "/screenshots/b.png" });
  });

  it("leaves a screen with no device when its only device is removed, and never removes the caption", () => {
    expect(withoutElement(slide("a"), "device", "iphone", "portrait")).toMatchObject({ layout: "no-device" });
    expect(withoutElement(slide("a"), "caption", "iphone", "portrait")).toEqual({});
  });
});

describe("languages", () => {
  const base = (): ProjectState => ({
    ...project([
      slide("a", { label: { en: "ONE", de: "EINS" }, headline: { en: "Hello", de: "Hallo" } }),
      slide("b", { label: {}, headline: { de: "Nur Deutsch" }, textElements: [{ id: "t", text: { en: "Note", de: "Notiz" }, transform: { x: 0, y: 0, width: 10, height: 10 } }] }),
    ]),
    locales: ["en", "de"],
    locale: "de",
  });

  it("adding a language opens it, and adding it again changes nothing", () => {
    const state = base();
    const next = withLocale(state, "fr");
    expect(next.locales).toEqual(["en", "de", "fr"]);
    expect(next.locale).toBe("fr");
    expect(withLocale(next, "FR")).toBe(next);
    expect(state.locales).toEqual(["en", "de"]);
  });

  it("removing a language removes its copy from every deck and moves off it", () => {
    const next = withoutLocale(base(), "de");
    expect(next.locales).toEqual(["en"]);
    expect(next.locale).toBe("en");
    const [a, b] = next.slidesByDevice.iphone;
    expect(a.label).toEqual({ en: "ONE" });
    expect(a.headline).toEqual({ en: "Hello" });
    expect(b.textElements![0].text).toEqual({ en: "Note" });
  });

  it("copy that existed only in the removed language moves to the first remaining one", () => {
    const next = withoutLocale(base(), "de");
    expect(next.slidesByDevice.iphone[1].headline).toEqual({ en: "Nur Deutsch" });
    const withoutEnglish = withoutLocale(base(), "en");
    expect(withoutEnglish.locale).toBe("de");
    expect(withoutEnglish.slidesByDevice.iphone[0].headline).toEqual({ de: "Hallo" });
  });

  it("a project keeps its last language, and an unknown one is ignored", () => {
    const one = withoutLocale(base(), "de");
    expect(withoutLocale(one, "en")).toBe(one);
    const state = base();
    expect(withoutLocale(state, "fr")).toBe(state);
  });
});

describe("placeholder copy", () => {
  it("is written in English when the project has it, else in its first language", () => {
    expect(newSlide("hero", ["de", "en"]).headline).toEqual({ en: "Edit this\nheadline." });
    expect(newSlide("hero", ["de", "fr"]).headline).toEqual({ de: "Edit this\nheadline." });
    expect(starterSlides("mac", ["en", "de"])).toBe(DEFAULT_PROJECT.slidesByDevice.mac);
    const [first] = starterSlides("mac", ["de"]);
    expect(Object.keys(first.label)).toEqual(["de"]);
    expect(pickText(first.headline, "de")).toBe(DEFAULT_PROJECT.slidesByDevice.mac[0].headline.en);
  });
});
