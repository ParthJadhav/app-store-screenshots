"use client";
import * as React from "react";
import { Toaster, toast } from "sonner";
import { DEFAULT_SCREENSHOT_FONT_ID, IMPORTED_FONT_FAMILY, hasTheme, screenshotFontFamily, themeById } from "@/lib/constants";
import { copySlide, updateDeck, updateSlide as updateSlideIn, withoutElement, withElementTransform } from "@/lib/deck";
import { canvasSize, deviceForOrientation, validOrientation } from "@/lib/devices";
import { preloadPaths } from "@/lib/export-assets";
import { setFrameAssets, type FrameFile, type MeasuredFrame } from "@/lib/frame-assets";
import { preloadImages, useImageCache } from "@/lib/image-cache";
import { getElementTransform } from "@/lib/layouts";
import { writeLocalized } from "@/lib/locale";
import { canLeaveScreen, nudgeStep, nudged } from "@/lib/placement";
import { useProject } from "@/lib/storage";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import type { Device, ElementId, ElementTransform, ImportedFont, Orientation, Scene, ScreenshotFontId, SelectedElement, Slide } from "@/lib/types";
import { Inspector } from "./inspector";
import { InspectorPanel } from "./inspector-panel";
import { PreviewStage } from "./preview-stage";
import { Sidebar } from "./sidebar";
import { StyleLab } from "./style-lab";
import { Toolbar } from "./toolbar";
import { useDeckExport } from "./use-deck-export";

// A phone held upright: too narrow for side panels, tall enough for a sheet
// under the canvas. Shorter screens (a phone on its side) keep the scrolling page.
const PHONE = "(width < 48rem) and (height >= 30rem)";

export function ScreenshotEditor() {
  const { state, setState, hydrated, savedAt, saveError, retrySave, conflict, resolveConflict, diskLoads, reset, resetDevice, undo, redo, canUndo, canRedo } = useProject();
  const [activeSlideId, setActiveSlideId] = React.useState<string | null>(null);
  const [selectedElement, setSelectedElement] = React.useState<SelectedElement | null>(null);
  const { exporting, inProgress: exportInProgress, exportDeck, layer: exportLayer } = useDeckExport();
  const [ready, setReady] = React.useState(false);
  const framesLoaded = useFrameAssets();
  // The inspector's previews and capture warnings read the image cache too.
  useImageCache();
  const [styleLabOpen, setStyleLabOpen] = React.useState(false);
  const phone = useMediaQuery(PHONE);
  // The latest committed project, for actions that must check nothing changed since.
  const latestState = React.useRef(state);
  React.useLayoutEffect(() => {
    latestState.current = state;
  }, [state]);

  const deckSlides = state.slidesByDevice[state.device];
  const currentSlides = React.useMemo(() => deckSlides || [], [deckSlides]);
  const activeSlide =
    currentSlides.find((s) => s.id === activeSlideId) || currentSlides[0] || null;
  const theme = themeById(state.themeId);
  const fontId = state.fontId || DEFAULT_SCREENSHOT_FONT_ID;
  const fontFamily = screenshotFontFamily(fontId);
  useImportedFontFace(state.importedFont);

  // Both corrections happen while rendering, so no frame ever paints a
  // selection that points at a screen or element that is no longer there.
  if (selectedElement && selectedElement.slideId !== activeSlide?.id) {
    setSelectedElement(null);
  }
  // Pin the default selection to its ID before reordering can change index 0.
  // A deleted/undone screen falls back to the first remaining screen.
  const fallbackSlideId = currentSlides[0]?.id ?? null;
  if (hydrated && activeSlideId !== fallbackSlideId && !currentSlides.some((slide) => slide.id === activeSlideId)) {
    setActiveSlideId(fallbackSlideId);
  }

  React.useEffect(() => {
    // Undo can restore a device whose orientation differs from the current one.
    const expected = validOrientation(state.device, state.orientation);
    if (state.orientation !== expected) {
      setState((p) => ({ ...p, orientation: expected }), { history: false });
    }
  }, [state.device, state.orientation, setState]);

  React.useEffect(() => {
    if (hydrated && state.themeId && !hasTheme(state.themeId)) {
      toast.warning("Using fallback theme", {
        description: `Theme "${state.themeId}" is not defined in src/lib/constants.ts.`,
        duration: 8000,
      });
    }
  }, [hydrated, state.themeId]);

  // Every deck's images, walked only when a deck or its settings change rather
  // than on each keystroke. `framesLoaded` is a dependency because the open
  // deck's bezels are only known once the frames have been measured.
  const { assetPaths, assetSig } = React.useMemo(() => {
    const paths = framesLoaded ? preloadPaths(state) : [];
    // Inline captures can be megabytes long; a length and tail stand in for them.
    return { assetPaths: paths, assetSig: paths.map((p) => (p.startsWith("data:") ? `data:${p.length}:${p.slice(-48)}` : p)).join("|") };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only these fields decide which images a project draws
  }, [framesLoaded, state.slidesByDevice, state.locales, state.device, state.orientation, state.appIcon]);

  React.useEffect(() => {
    // Wait for the bezel measurements, so the first paint already has the
    // open deck's bezel cached instead of swapping it in under the user.
    if (!hydrated || !framesLoaded) return;
    let cancelled = false;
    // Everything that draws images subscribes to the cache, so it repaints as they arrive.
    preloadImages(assetPaths).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => { cancelled = true; };
    // assetPaths is derived from assetSig; depending on the string keeps the
    // effect from re-firing when slidesByDevice churns without path changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, framesLoaded, assetSig]);

  React.useEffect(() => {
    if (saveError) {
      toast.error("Couldn't load or save project file", {
        description: saveError,
        duration: 8000,
      });
    }
  }, [saveError]);

  React.useEffect(() => {
    if (diskLoads > 0) {
      toast("Project updated from disk", {
        description: "The project file changed outside this editor. Undo brings back what was open.",
        duration: 5000,
      });
    }
  }, [diskLoads]);

  const updateSlide = React.useCallback(
    (id: string, update: (slide: Slide) => Partial<Slide>) => setState((prev) => updateSlideIn(prev, id, update)),
    [setState],
  );

  const reorderSlides = React.useCallback(
    (next: Slide[]) => setState((prev) => updateDeck(prev, prev.device, () => next), { coalesce: false }),
    [setState],
  );

  // Reads the committed project instead of closing over it, so the sidebar's
  // memoised thumbnails keep the same handler from one edit to the next.
  const deleteSlide = React.useCallback(
    (id: string) => {
      const dev = latestState.current.device;
      const slides = latestState.current.slidesByDevice[dev] || [];
      const idx = slides.findIndex((s) => s.id === id);
      if (idx === -1) return;
      const snap = slides[idx];
      const fallback = slides[idx + 1] || slides[idx - 1] || null;

      setState((prev) => updateDeck(prev, dev, (cur) => cur.filter((s) => s.id !== id)), { coalesce: false });
      setActiveSlideId((cur) => (cur === id ? fallback?.id || null : cur));

      toast("Screen deleted", {
        action: {
          label: "Undo",
          onClick: () => {
            setState((prev) => updateDeck(prev, dev, (cur) =>
              cur.some((s) => s.id === snap.id) ? cur : [...cur.slice(0, idx), snap, ...cur.slice(idx)],
            ), { coalesce: false });
            setActiveSlideId(snap.id);
          },
        },
        duration: 6000,
      });
    },
    [setState],
  );

  const addSlide = React.useCallback(
    (slide: Slide) => {
      setState((prev) => updateDeck(prev, prev.device, (slides) => [...slides, slide]), { coalesce: false });
      setActiveSlideId(slide.id);
    },
    [setState],
  );

  const patchLocalized = React.useCallback(
    (slideId: string, key: "label" | "headline", value: string) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => ({ [key]: writeLocalized(slide[key], prev.locale, value) }))),
    [setState],
  );

  const patchElementTransform = React.useCallback(
    (slideId: string, elementId: ElementId, transform: ElementTransform) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => withElementTransform(slide, elementId, transform))),
    [setState],
  );

  const patchTextElementText = React.useCallback(
    (slideId: string, textId: string, value: string) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => ({
        textElements: (slide.textElements || []).map((element) =>
          element.id === textId ? { ...element, text: writeLocalized(element.text, prev.locale, value) } : element,
        ),
      }))),
    [setState],
  );

  const duplicateSlide = React.useCallback(
    (id: string) => {
      let newId: string | null = null;
      setState((prev) => updateDeck(prev, prev.device, (slides) => {
        const idx = slides.findIndex((s) => s.id === id);
        if (idx === -1) return slides;
        const copy = copySlide(slides[idx]);
        newId = copy.id;
        return [...slides.slice(0, idx + 1), copy, ...slides.slice(idx + 1)];
      }), { coalesce: false });
      if (newId) setActiveSlideId(newId);
    },
    [setState],
  );

  const patchLabel = React.useCallback((slideId: string, v: string) => patchLocalized(slideId, "label", v), [patchLocalized]);
  const patchHeadline = React.useCallback((slideId: string, v: string) => patchLocalized(slideId, "headline", v), [patchLocalized]);

  // Keyed on the screen's id, not the screen: it stays the same function while
  // the screen is edited, so the memoised canvas isn't re-rendered for it.
  const currentSlideId = activeSlide?.id ?? null;
  const removeElement = React.useCallback((id: ElementId) => {
    if (!currentSlideId || id === "caption" || exportInProgress.current) return;
    setState(prev => updateSlideIn(prev, currentSlideId, slide =>
      withoutElement(slide, id, prev.device, prev.orientation)), { coalesce: false });
    setSelectedElement(null);
  }, [currentSlideId, exportInProgress, setState]);

  // Arrow keys move the selected element by about one preview pixel (ten with Shift).
  const nudgeElement = React.useCallback((slideId: string, elementId: ElementId, dx: number, dy: number) => {
    setState((prev) => {
      const slides = prev.slidesByDevice[prev.device] || [];
      const index = slides.findIndex((slide) => slide.id === slideId);
      const slide = slides[index];
      const current = slide && getElementTransform(slide, prev.device, prev.orientation, elementId);
      if (!slide || !current) return prev;
      const { cW, cH } = canvasSize(prev.device, prev.orientation);
      const next = nudged(current, dx, dy, {
        width: prev.connectedCanvas ? cW * slides.length : cW,
        height: cH,
        offsetX: prev.connectedCanvas ? index * cW : 0,
        allowOverflow: canLeaveScreen(elementId, prev.connectedCanvas),
      });
      if (next.x === current.x && next.y === current.y) return prev;
      return updateSlideIn(prev, slideId, (s) => withElementTransform(s, elementId, next));
    });
  }, [setState]);

  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inTextField = isTextEditable(target);
      const inControl =
        inTextField || (!!target && (target.tagName === "INPUT" || target.tagName === "SELECT"));
      if (exportInProgress.current || e.defaultPrevented) return;
      // Radix menus/dialogs and dnd-kit own keyboard navigation while active.
      if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"], [role="tablist"], [aria-roledescription="sortable"]')) return;

      if (e.key === "Escape") {
        setSelectedElement(null);
        if (target && "blur" in target && typeof target.blur === "function") target.blur();
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && (e.key === "z" || e.key === "Z" || e.key === "y" || e.key === "Y")) {
        if (inTextField) return;
        e.preventDefault();
        if (e.key === "y" || e.key === "Y" || e.shiftKey) redo();
        else undo();
        return;
      }

      if (inControl) return;

      if (!currentSlides.length) return;
      const selected = selectedElement && selectedElement.slideId === activeSlide?.id ? selectedElement : null;
      if (selected && !mod && !e.altKey && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = nudgeStep(canvasSize(state.device, state.orientation).cW, e.shiftKey);
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        nudgeElement(selected.slideId, selected.elementId, dx, dy);
        return;
      }
      const idx = activeSlide ? currentSlides.findIndex((s) => s.id === activeSlide.id) : -1;
      if (e.key === "ArrowDown" || (e.key === "j" && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        const next = currentSlides[Math.min(currentSlides.length - 1, idx + 1)];
        if (next) setActiveSlideId(next.id);
      } else if (e.key === "ArrowUp" || (e.key === "k" && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        const next = currentSlides[Math.max(0, idx - 1)];
        if (next) setActiveSlideId(next.id);
      } else if ((e.key === "d" || e.key === "D") && (e.metaKey || e.ctrlKey)) {
        if (activeSlide) {
          e.preventDefault();
          duplicateSlide(activeSlide.id);
        }
      } else if ((e.key === "Backspace" || e.key === "Delete") && !e.repeat && !e.isComposing) {
        if (mod && activeSlide) {
          e.preventDefault();
          deleteSlide(activeSlide.id);
        } else if (!mod && !e.altKey && selectedElement && selectedElement.slideId === activeSlide?.id && selectedElement.elementId !== "caption") {
          e.preventDefault();
          removeElement(selectedElement.elementId);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeSlide, currentSlides, duplicateSlide, deleteSlide, selectedElement, removeElement, nudgeElement, state.device, state.orientation, exportInProgress, undo, redo]);

  // The toolbar is memoised: these stay the same functions between edits, so
  // typing on the canvas doesn't re-render its menus.
  const toolbarActions = React.useMemo(() => ({
    setAppName: (appName: string) => setState((p) => ({ ...p, appName })),
    setThemeId: (themeId: string) => setState((p) => ({ ...p, themeId })),
    setConnectedCanvas: (connectedCanvas: boolean) => setState((p) => ({ ...p, connectedCanvas })),
    setScene: (scene: Scene | undefined) => setState((p) => ({ ...p, scene })),
    setFontId: (fontId: ScreenshotFontId) => setState((p) => ({ ...p, fontId })),
    setImportedFont: (importedFont: ImportedFont) => setState((p) => ({ ...p, fontId: "self-hosted", importedFont })),
    setLocale: (locale: string) => setState((p) => ({ ...p, locale }), { history: false }),
    setDevice: (device: Device) =>
      setState((p) => ({ ...p, device, orientation: validOrientation(device, p.orientation) }), { history: false }),
    // A Duo orientation is its own deck: switching opens it rather than
    // re-laying out the current one, so both compositions survive.
    setOrientation: (orientation: Orientation) =>
      setState((p) => ({ ...p, orientation, device: deviceForOrientation(p.device, orientation) }), { history: false }),
    onOpenStyleLab: () => setStyleLabOpen(true),
    onExport: () => void exportDeck(latestState.current),
    onResetAll: () => {
      reset();
      setActiveSlideId(null);
      toast.success("Reset all devices to defaults");
    },
    onResetDevice: () => {
      const { device } = latestState.current;
      resetDevice(device);
      setActiveSlideId(null);
      toast.success(`Reset ${device} to defaults`);
    },
  }), [setState, exportDeck, reset, resetDevice]);

  if (!hydrated || !ready || !framesLoaded) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-2 text-muted-foreground">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
          <p className="text-sm">Loading editor…</p>
        </div>
      </div>
    );
  }

  const busy = !!exporting;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <Toaster position="bottom-center" richColors closeButton />
      <Toolbar
        {...toolbarActions}
        appName={state.appName}
        themeId={state.themeId}
        connectedCanvas={state.connectedCanvas}
        scene={state.scene}
        fontId={fontId}
        importedFont={state.importedFont}
        locale={state.locale}
        locales={state.locales}
        device={state.device}
        orientation={state.orientation}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        exporting={exporting}
        savedAt={savedAt}
        saveError={saveError}
        onRetrySave={retrySave}
        conflict={conflict}
        onResolveConflict={resolveConflict}
        busy={busy}
      />

      <div
        inert={busy}
        aria-busy={busy}
        className={cn("relative flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden", phone ? "overflow-hidden" : "overflow-y-auto")}
      >
        <aside className="lg:w-72 w-full shrink-0 border-r bg-card lg:max-h-none max-h-64 overflow-hidden">
          <Sidebar
            slides={currentSlides}
            activeId={activeSlide?.id || null}
            device={state.device}
            orientation={state.orientation}
            theme={theme}
            locale={state.locale}
            appName={state.appName}
            appIcon={state.appIcon}
            fontFamily={fontFamily}
            connectedCanvas={state.connectedCanvas}
            scene={state.scene}
            disabled={busy}
            onReorder={reorderSlides}
            onSelect={setActiveSlideId}
            onDelete={deleteSlide}
            onDuplicate={duplicateSlide}
            onAdd={addSlide}
          />
        </aside>

        <main
          className={cn(
            "order-first flex items-stretch overflow-hidden lg:order-0 lg:h-auto lg:min-h-0 lg:flex-1",
            // On a phone the canvas takes whatever the screens and the sheet leave.
            phone ? "min-h-0 flex-1" : "h-[clamp(16rem,55dvh,32rem)] shrink-0",
          )}
        >
          {activeSlide && currentSlides.length > 0 ? (
            <PreviewStage
              slides={currentSlides}
              activeSlideId={activeSlide.id}
              device={state.device}
              orientation={state.orientation}
              theme={theme}
              locale={state.locale}
              appName={state.appName}
              appIcon={state.appIcon}
              fontFamily={fontFamily}
              connectedCanvas={state.connectedCanvas}
              scene={state.scene}
              selectedElement={selectedElement}
              onActiveSlideChange={setActiveSlideId}
              onLabelChange={patchLabel}
              onHeadlineChange={patchHeadline}
              onTextElementTextChange={patchTextElementText}
              onElementChange={patchElementTransform}
              onSelectElement={setSelectedElement}
              onRemoveElement={removeElement}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
              <p className="font-medium text-foreground">No screen selected</p>
              <p>Choose Add screen to get started.</p>
            </div>
          )}
        </main>

        <InspectorPanel sheet={phone} label="Screen settings" meta={`editing · ${state.locale.toUpperCase()}`}>
          {activeSlide ? (
            <Inspector
              key={`${state.device}:${activeSlide.id}`}
              slide={activeSlide}
              device={state.device}
              orientation={state.orientation}
              theme={theme}
              locale={state.locale}
              embedded={phone}
              appIcon={state.appIcon}
              onAppIconChange={(appIcon) => setState((p) => ({ ...p, appIcon }))}
              selectedElementId={
                selectedElement?.slideId === activeSlide.id ? selectedElement.elementId : null
              }
              onChange={(patch) => setState(prev => updateSlideIn(prev, activeSlide.id, () => patch),
                { coalesce: patch.layout === undefined })}
              onUpdate={(update) => updateSlide(activeSlide.id, update)}
              onRemoveElement={removeElement}
              onSelectElement={(elementId) =>
                setSelectedElement(
                  elementId ? { slideId: activeSlide.id, elementId } : null,
                )
              }
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Nothing to inspect</p>
              <p className="text-xs">Screen settings will appear here once you add or select one.</p>
            </div>
          )}
        </InspectorPanel>
      </div>

      <StyleLab
        open={styleLabOpen}
        onOpenChange={setStyleLabOpen}
        state={state}
        onApply={(next, look) => {
          setState(next, { coalesce: false });
          setSelectedElement(null);
          toast.success(`Applied ${look.name}`, {
            action: {
              label: "Undo",
              onClick: () => {
                // Only undo the look itself, never an edit made after it.
                if (latestState.current === next) undo();
                else toast("Use the toolbar Undo", { description: "You've edited the deck since applying this look." });
              },
            },
            duration: 8000,
          });
        }}
        onSavedLooksChange={(savedLooks) =>
          // A look library, not a deck edit: keep it out of undo history.
          setState((p) => ({ ...p, savedLooks: savedLooks.length ? savedLooks : undefined }), { history: false })
        }
      />

      {exportLayer}
    </div>
  );
}

// Text fields and contenteditable text keep their native undo/redo, selection,
// and deletion. Sliders, colour pickers, checkboxes and buttons have no text
// history of their own, so the editor's shortcuts still apply while they're focused.
const NON_TEXT_INPUT_TYPES = new Set(["range", "color", "checkbox", "radio", "button", "submit", "reset", "file"]);

function isTextEditable(target: HTMLElement | null) {
  if (!target) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  if (target.tagName === "INPUT") return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
  return false;
}

// Registers the imported font in <head>, not inside the canvases: html-to-image
// embeds @font-face rules it finds in document.styleSheets, while a <style>
// cloned into the export SVG would point at a URL the SVG image can't load.
function useImportedFontFace(font: ImportedFont | undefined) {
  const src = font?.src;
  const format = font?.format;
  React.useEffect(() => {
    if (!src || !format) return;
    const style = document.createElement("style");
    style.dataset.importedScreenshotFont = "";
    style.textContent = `@font-face { font-family: "${IMPORTED_FONT_FAMILY}"; src: url("${src}") format("${format}"); font-display: block; }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [src, format]);
}

// Measures any Apple bezels the user added to public/frames/ before the
// first Duo frame renders. Missing files are normal; the drawn frame is used.
function useFrameAssets() {
  const [loaded, setLoaded] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch("/api/frames", { cache: "no-store", signal: AbortSignal.timeout(15000) });
        const json = (await resp.json()) as {
          ok: boolean;
          frames?: Partial<Record<FrameFile, MeasuredFrame>>;
          errors?: Partial<Record<FrameFile, string>>;
        };
        if (cancelled) return;
        setFrameAssets(json.frames ?? {});
        const errors = Object.values(json.errors ?? {});
        if (errors.length) {
          toast.warning("A device bezel couldn't be used", {
            description: `${errors.join("\n")}\nThe drawn frame is shown instead.`,
            duration: 12000,
          });
        }
      } catch (error) {
        // No frames route (e.g. a static build): the drawn frames still work.
        console.warn("Device bezels unavailable; using drawn frames.", error);
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);
  return loaded;
}
