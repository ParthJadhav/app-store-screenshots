import { act, createElement, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Inspector } from "@/components/editor/inspector";
import type { PreviewStage } from "@/components/editor/preview-stage";
import { ScreenshotEditor } from "@/components/editor/screenshot-editor";
import type { Toolbar } from "@/components/editor/toolbar";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { toImageElementId, toTextElementId } from "@/lib/elements";
import type { Slide } from "@/lib/types";

// The editor's own state, history, disk polling and keyboard handler are real.
// Its panels only hand over the props their buttons use, so no DOM is needed.
const panels = vi.hoisted(() => ({}) as {
  toolbar: ComponentProps<typeof Toolbar>;
  stage: ComponentProps<typeof PreviewStage>;
  inspector: ComponentProps<typeof Inspector>;
});
vi.mock("@/components/editor/toolbar", () => ({ Toolbar: (props: typeof panels.toolbar) => { panels.toolbar = props; return null; } }));
vi.mock("@/components/editor/preview-stage", () => ({ PreviewStage: (props: typeof panels.stage) => { panels.stage = props; return null; } }));
vi.mock("@/components/editor/inspector", () => ({ Inspector: (props: typeof panels.inspector) => { panels.inspector = props; return null; } }));
vi.mock("@/components/editor/inspector-panel", () => ({ InspectorPanel: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/editor/sidebar", () => ({ Sidebar: () => null }));
vi.mock("@/components/editor/style-lab", () => ({ StyleLab: () => null }));
vi.mock("sonner", () => ({ Toaster: () => null, toast: Object.assign(() => {}, { error() {}, success() {}, warning() {} }) }));

/** Just enough of an element for React to mount the editor's wrappers. */
class FakeElement extends EventTarget {
  nodeType = 1;
  textContent = "";
  constructor(public tagName: string, public ownerDocument: object) { super(); }
  setAttribute() {}
  removeAttribute() {}
  appendChild() {}
  insertBefore() {}
  removeChild() {}
}

const slide = (id: string): Slide => ({ id, layout: "no-device", screenshot: "", label: { en: "FEATURE" }, headline: { en: id } });
const transform = { x: 20, y: 40, width: 200, height: 100 };
const overlays = {
  text: { id: toTextElementId("added"), patch: { textElements: [{ id: "added", text: { en: "New text" }, transform }] } },
  image: { id: toImageElementId("added"), patch: { imageElements: [{ id: "added", src: "", transform }] } },
};

const original = { ...DEFAULT_PROJECT, device: "watchos", slidesByDevice: { watchos: [slide("First"), slide("Second")] } };
let disk: { state: unknown; etag: string };
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  vi.useFakeTimers();
  disk = { state: original, etag: "before" };
  const window = Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {},
    closest: () => null, // Keys are dispatched here, so it stands in for <body> as their target.
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  });
  const document: object = Object.assign(new EventTarget(), {
    nodeType: 9, defaultView: window, hidden: false,
    documentElement: { classList: { toggle() {} } },
    createElement: (tag: string) => new FakeElement(tag.toUpperCase(), document),
  });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/frames") return Response.json({ ok: true, frames: {} });
    if (url === "/api/project/revision") return Response.json({ revision: disk.etag });
    if (url !== "/api/project") return new Response(null, { status: 404 });
    if (init?.method === "POST") disk = { state: JSON.parse(init.body as string), etag: "saved" };
    return Response.json({ ok: true, state: disk.state }, { headers: { etag: disk.etag } });
  });
  root = createRoot(new FakeElement("DIV", document) as unknown as HTMLElement);
  await act(async () => root.render(createElement(ScreenshotEditor)));
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(screens()).toEqual(["First", "Second"]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const screens = () => panels.stage.slides.map((s) => s.headline.en);
const activeScreen = () => panels.inspector.slide.id;
const undo = () => act(async () => panels.toolbar.onUndo());
const press = (key: string, modifiers = {}) => act(async () => window.dispatchEvent(Object.assign(new Event("keydown"), {
  key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, getModifierState: () => false, ...modifiers,
})));

/** What the inspector's Text and Image buttons do. */
async function add(kind: keyof typeof overlays) {
  const { id, patch } = overlays[kind];
  await act(async () => {
    panels.inspector.onChange(patch);
    panels.inspector.onSelectElement(id);
  });
  expect(panels.inspector.selectedElementId).toBe(id);
}

it.each(["text", "image"] as const)("Arrow Down opens the next screen after undoing a new %s overlay", async (kind) => {
  await add(kind);
  await undo();
  await press("ArrowDown");
  expect(activeScreen()).toBe("Second");
});

it.each(["text", "image"] as const)("⌘D duplicates the screen after undoing a new %s overlay", async (kind) => {
  await add(kind);
  await undo();
  await press("d", { metaKey: true });
  expect(screens()).toEqual(["First", "First", "Second"]);
});

it("Arrow Down opens the next screen after a disk refresh drops the selected overlay", async () => {
  await add("text");
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(disk.etag).toBe("saved");
  disk = { state: original, etag: "after" };
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(panels.inspector.slide.textElements).toBeUndefined();
  await press("ArrowDown");
  expect(activeScreen()).toBe("Second");
});

it("an overlay that survives Undo or a disk refresh stays selected", async () => {
  const top = () => panels.inspector.slide.textElements![0].transform.y;
  await add("text");
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  await press("ArrowDown");
  expect(top()).toBeGreaterThan(transform.y);
  await undo();
  expect(top()).toBe(transform.y);
  expect(panels.inspector.selectedElementId).toBe(overlays.text.id);

  await act(async () => vi.advanceTimersByTimeAsync(1000));
  disk = { state: { ...(disk.state as object), appName: "Renamed on disk" }, etag: "after" };
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(panels.toolbar.appName).toBe("Renamed on disk");
  expect(panels.inspector.selectedElementId).toBe(overlays.text.id);

  await press("ArrowDown");
  expect(top()).toBeGreaterThan(transform.y);
  expect(activeScreen()).toBe("First");
});
