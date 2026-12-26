"use client";
import * as React from "react";
import { Toaster, toast } from "sonner";
import { useAppearance } from "@/lib/use-appearance";
import { DEFAULT_SCREENSHOT_FONT_ID, IMPORTED_FONT_FAMILY, hasTheme, screenshotFontFamily, themeById } from "@/lib/constants";
import { copySlide, openDevice, updateDeck, updateSlide as updateSlideIn, withLocale, withoutElement, withoutLocale, withElementTransform } from "@/lib/deck";
import { newSlide } from "@/lib/defaults";
import { ALL_DEVICES, DEVICES, canvasSize, deviceForOrientation, validOrientation } from "@/lib/devices";
import { ELEMENT_CLIPBOARD_TYPE, copyElement, duplicateElement, isCopyable, parseElement, pasteElement, placementBounds, restack, serializeElement, type CopiedElement } from "@/lib/element-edits";
import { deckAssetPaths, preloadPaths } from "@/lib/export-assets";
import { setFrameAssets, type FrameFile, type MeasuredFrame } from "@/lib/frame-assets";
import { didFail, preloadImages, refreshCanvasImages, useImageCache } from "@/lib/image-cache";
import { getElementTransform, isFeatureGraphic } from "@/lib/layouts";
import { localeName, pickText, writeLocalized } from "@/lib/locale";
import { alignedToScreen, canLeaveScreen, nudgeStep, nudged, type PlacementBounds, type ScreenAlignment } from "@/lib/placement";
import { useProject } from "@/lib/storage";
import { usePhoneLayout } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import type { Device, ElementId, ElementTransform, ImportedFont, Orientation, Scene, ScreenshotFontId, SelectedElement, Slide } from "@/lib/types";
import { Inspector } from "./inspector";
import { InspectorPanel } from "./inspector-panel";
import { PreviewStage } from "./preview-stage";
import { importImage } from "./screenshot-picker";
import { ScreenFinder } from "./screen-finder";
import { Sidebar } from "./sidebar";
import { StyleLab } from "./style-lab";
import { Toolbar } from "./toolbar";
import { TranslationReview } from "./translation-review";
import { useDeckExport } from "./use-deck-export";

export function ScreenshotEditor() {
  // Keep each deck's place for this session, including when Undo changes devices.
  const [activeIds, setActiveIds] = React.useState<Partial<Record<Device, string | null>>>({});
  const revealScreen = React.useCallback((device: Device, id: string | null) => {
    setActiveIds((prev) => prev[device] === id ? prev : { ...prev, [device]: id });
  }, []);
  const { state, setState, hydrated, savedAt, saveError, retrySave, conflict, resolveConflict, diskLoads, reset, resetDevice, undo, redo, canUndo, canRedo } = useProject(revealScreen);
  const activeSlideId = activeIds[state.device] ?? null;
  const setActiveSlideId = React.useCallback((id: string | null) => {
    revealScreen(state.device, id);
  }, [revealScreen, state.device]);
  // Screen and element IDs are unique within a deck only.
  const [selectedElement, setSelection] = React.useState<(SelectedElement & { device: Device }) | null>(null);
  const setSelectedElement = React.useCallback((element: SelectedElement | null) => {
    setSelection(element && { ...element, device: state.device });
  }, [state.device]);
  const { status: exportStatus, inProgress: exportRunningRef, exportDeck, layer: exportLayer } = useDeckExport();
  const [ready, setReady] = React.useState(false);
  const framesLoaded = useFrameAssets();
  // The inspector's previews and capture warnings read the image cache too.
  useImageCache();
  const [loadingImages, setLoadingImages] = React.useState(false);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [finderOpen, setFinderOpen] = React.useState(false);
  const [styleLabOpen, setStyleLabOpen] = React.useState(false);
  const phone = usePhoneLayout();
  const { appearance, dark, setAppearance } = useAppearance();
  // The latest committed project, for actions that must check nothing changed since.
  const latestState = React.useRef(state);
  React.useLayoutEffect(() => {
    latestState.current = state;
  }, [state]);
  const latestActiveSlideId = React.useRef<string | null>(null);

  const deckSlides = state.slidesByDevice[state.device];
  const currentSlides = React.useMemo(() => deckSlides || [], [deckSlides]);
  const activeSlide =
    currentSlides.find((s) => s.id === activeSlideId) || currentSlides[0] || null;
  React.useLayoutEffect(() => {
    latestActiveSlideId.current = activeSlide?.id ?? null;
  }, [activeSlide]);
  const theme = themeById(state.themeId);
  const fontId = state.fontId || DEFAULT_SCREENSHOT_FONT_ID;
  const fontFamily = screenshotFontFamily(fontId);
  useImportedFontFace(state.importedFont);

  // Both corrections happen while rendering, so no frame ever paints a
  // selection that points at a screen or element that is no longer there.
  if (selectedElement && (selectedElement.device !== state.device || selectedElement.slideId !== activeSlide?.id)) {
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

  // The open deck's bezels are known only once the frames have been measured.
  const { assetPaths, assetSig } = React.useMemo(() => {
    const paths = framesLoaded ? preloadPaths(state) : [];
    // Inline captures can be megabytes long; a length and tail stand in for them.
    return { assetPaths: paths, assetSig: paths.map((p) => (p.startsWith("data:") ? `data:${p.length}:${p.slice(-48)}` : p)).join("|") };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only these fields decide which images a project draws
  }, [framesLoaded, state.slidesByDevice, state.locale, state.device, state.orientation, state.appIcon]);

  React.useEffect(() => {
    // Wait for the bezel measurements, so the first paint already has the
    // open deck's bezel cached instead of swapping it in under the user.
    if (!hydrated || !framesLoaded) return;
    let cancelled = false;
    // Everything that draws images subscribes to the cache, so it repaints as they arrive.
    const offlinePreview = navigator.onLine === false;
    let usedFallback = false;
    preloadImages(assetPaths, { offlinePreview, onOfflinePreview: () => { usedFallback = true; } }).finally(() => {
      if (cancelled) return;
      setReady(true);
      if (usedFallback || (offlinePreview && !navigator.onLine && assetPaths.length)) {
        toast.warning("Offline preview", {
          id: "offline-preview",
          description: "Cached images may be out of date. Reconnect to check for changes and load missing images.",
        });
      }
    });
    return () => { cancelled = true; };
    // assetPaths is derived from assetSig; depending on the string keeps the
    // effect from re-firing when slidesByDevice churns without path changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, framesLoaded, assetSig]);

  // Captures are often retaken under the same name while another app is in front.
  React.useEffect(() => {
    if (!hydrated || !framesLoaded) return;
    let refreshing: Promise<void> | undefined;
    const refresh = (event: Event) => {
      if (event.type === "online") toast.dismiss("offline-preview");
      if (document.hidden || exportRunningRef.current) return;
      // Reconnect can happen before startup finishes, or during a stalled
      // focus refresh. Supersede those reads even if they haven't failed yet.
      if (event.type !== "online" && (!ready || refreshing)) return;
      const read = refreshCanvasImages(assetPaths);
      refreshing = read;
      void read.finally(() => {
        if (refreshing === read) refreshing = undefined;
      });
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- assetSig stands in for assetPaths, as above
  }, [hydrated, framesLoaded, ready, assetSig, exportRunningRef]);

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
    (id: string, update: (slide: Slide) => Partial<Slide>, editKey?: string) =>
      setState((prev) => updateSlideIn(prev, id, update), { screen: id, editKey }),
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

      setState((prev) => updateDeck(prev, dev, (cur) => cur.filter((s) => s.id !== id)), { screen: { undo: id, redo: fallback?.id ?? null } });
      setActiveIds((cur) => cur[dev] === id ? { ...cur, [dev]: fallback?.id ?? null } : cur);

      toast("Screen deleted", {
        action: {
          label: "Undo",
          onClick: () => {
            const current = latestState.current;
            const deck = current.slidesByDevice[dev] ?? [];
            if (deck.some((s) => s.id === snap.id)) return;
            setState((prev) => updateDeck(prev, dev, (cur) =>
              [...cur.slice(0, idx), snap, ...cur.slice(idx)],
            ), { screen: current.device === dev ? { undo: latestActiveSlideId.current, redo: id } : undefined });
            setActiveIds((cur) => ({ ...cur, [dev]: snap.id }));
          },
        },
        duration: 6000,
      });
    },
    [setState],
  );

  function appendScreens(added: Slide[]) {
    setState((prev) => updateDeck(prev, state.device, (slides) => [...slides, ...added]), {
      screen: { undo: latestActiveSlideId.current, redo: added[0].id },
    });
    setActiveSlideId(added[0].id);
  }

  const patchLocalized = React.useCallback(
    (slideId: string, key: "label" | "headline", value: string) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => ({
        [key]: writeLocalized(slide[key], prev.locale, value),
      })), { screen: slideId, editKey: JSON.stringify([slideId, key]) }),
    [setState],
  );

  const patchElementTransform = React.useCallback(
    (slideId: string, elementId: ElementId, transform: ElementTransform) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => withElementTransform(slide, elementId, transform)), { screen: slideId }),
    [setState],
  );

  const patchTextElementText = React.useCallback(
    (slideId: string, textId: string, value: string) =>
      setState((prev) => updateSlideIn(prev, slideId, (slide) => ({
        textElements: (slide.textElements || []).map((element) =>
          element.id === textId ? { ...element, text: writeLocalized(element.text, prev.locale, value) } : element,
        ),
      })), { screen: slideId, editKey: JSON.stringify([slideId, "overlay", textId]) }),
    [setState],
  );

  const duplicateSlide = React.useCallback(
    (id: string) => {
      const project = latestState.current;
      const source = project.slidesByDevice[project.device]?.find((s) => s.id === id);
      if (!source) return;
      const copy = copySlide(source);
      setState((prev) => updateDeck(prev, prev.device, (slides) => {
        const index = slides.findIndex((s) => s.id === id);
        return [...slides.slice(0, index + 1), copy, ...slides.slice(index + 1)];
      }), { screen: { undo: latestActiveSlideId.current, redo: copy.id } });
      setActiveSlideId(copy.id);
    },
    [setState, setActiveSlideId],
  );

  const patchLabel = React.useCallback((slideId: string, v: string) => patchLocalized(slideId, "label", v), [patchLocalized]);
  const patchHeadline = React.useCallback((slideId: string, v: string) => patchLocalized(slideId, "headline", v), [patchLocalized]);

  // Keyed on the screen's id, not the screen: it stays the same function while
  // the screen is edited, so the memoised canvas isn't re-rendered for it.
  const currentSlideId = activeSlide?.id ?? null;
  const removeElement = React.useCallback((id: ElementId) => {
    if (!currentSlideId || id === "caption" || exportRunningRef.current) return;
    setState(prev => updateSlideIn(prev, currentSlideId, slide =>
      withoutElement(slide, id, prev.device, prev.orientation)), { screen: currentSlideId });
    setSelectedElement(null);
  }, [currentSlideId, exportRunningRef, setState, setSelectedElement]);

  // Overlays (text and images) can be duplicated, and pasted onto any screen
  // that takes them. Each is its own undo step and leaves the new one selected.
  const addCopy = React.useCallback((slideId: string, make: (slide: Slide, device: Device, orientation: Orientation, within: PlacementBounds) => ReturnType<typeof duplicateElement>) => {
    if (exportRunningRef.current) return false;
    const made: { id: ElementId | null } = { id: null };
    setState((prev) => {
      const slides = prev.slidesByDevice[prev.device] || [];
      const index = slides.findIndex((s) => s.id === slideId);
      const slide = slides[index];
      // Text and image overlays only cross screen edges on a connected canvas.
      const within = placementBounds(prev, index, prev.connectedCanvas);
      const result = slide && !isFeatureGraphic(slide, prev.device) ? make(slide, prev.device, prev.orientation, within) : null;
      if (!result) return prev;
      made.id = result.id;
      return updateSlideIn(prev, slideId, () => result.patch);
    }, { screen: slideId });
    if (made.id) setSelectedElement({ slideId, elementId: made.id });
    return !!made.id;
  }, [exportRunningRef, setState, setSelectedElement]);

  const duplicateSelectedElement = React.useCallback((id: ElementId) => {
    if (currentSlideId) addCopy(currentSlideId, (slide, device, orientation, within) => duplicateElement(slide, id, device, orientation, within));
  }, [addCopy, currentSlideId]);

  const pasteCopiedElement = React.useCallback((copied: CopiedElement) => {
    if (!currentSlideId) return;
    const pasted = addCopy(currentSlideId, (slide, device, orientation, within) => pasteElement(slide, copied, device, orientation, within));
    if (!pasted && !exportRunningRef.current) toast("Can't paste here", { description: "This screen doesn't take extra text or images." });
  }, [addCopy, currentSlideId, exportRunningRef]);

  // Copy, cut and paste go through the system clipboard, so an overlay can be
  // carried to another screen, device, tab or project. Text fields, and any
  // text selected on the page, keep the browser's own behaviour.
  React.useEffect(() => {
    const selected = selectedElement && selectedElement.slideId === currentSlideId ? selectedElement : null;

    function onCopy(event: ClipboardEvent) {
      if (!selected || !isCopyable(selected.elementId) || exportRunningRef.current || !ownsClipboard(event) || !event.clipboardData) return;
      if (window.getSelection()?.isCollapsed === false) return;
      const project = latestState.current;
      const slide = (project.slidesByDevice[project.device] || []).find((s) => s.id === selected.slideId);
      const copied = slide && copyElement(slide, selected.elementId, project.device, project.orientation);
      if (!copied) return;
      event.preventDefault();
      event.clipboardData.setData(ELEMENT_CLIPBOARD_TYPE, serializeElement(copied));
      // What another app gets: the words, or where the image lives.
      event.clipboardData.setData("text/plain", copied.kind === "text" ? pickText(copied.element.text, project.locale) : copied.element.src.startsWith("data:") ? "" : copied.element.src);
      if (event.type === "cut") removeElement(selected.elementId);
    }

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
    };
  }, [selectedElement, currentSlideId, exportRunningRef, removeElement]);

  // A pending upload belongs to the original project and destination. Do not
  // redirect it to another deck or screen while waiting for the server.
  const importGeneration = React.useRef(0);
  const [progress, setProgress] = React.useState<string | null>(null);
  const batch = React.useRef<symbol | null>(null);
  const cancelImport = React.useCallback(() => {
    batch.current = null;
    setProgress(null);
  }, []);
  const busy = !!exportStatus;
  React.useLayoutEffect(() => () => {
    importGeneration.current++;
    cancelImport();
  }, [diskLoads, state.device, state.orientation, busy, cancelImport]);

  async function importScreens(files: File[]) {
    if (batch.current || exportRunningRef.current || state.device === "feature-graphic") return;
    const token = Symbol();
    batch.current = token;
    const current = () => batch.current === token && !exportRunningRef.current;
    const added: Slide[] = [];
    const skipped: string[] = [];
    try {
      // Decode one capture at a time, then record the whole batch as one edit.
      for (const [index, file] of files.entries()) {
        setProgress(`${index + 1}/${files.length}`);
        try {
          const image = await importImage(file, current);
          if (image) added.push({ ...newSlide(DEVICES[state.device].newSlideLayout, state.locales), screenshot: image.src });
        } catch (error) {
          skipped.push(`${file.name} — ${error instanceof Error ? error.message : "Image import failed"}`);
        }
        if (!current()) return;
      }
      if (added.length) appendScreens(added);
      const summary = `Added ${added.length} screen${added.length === 1 ? "" : "s"}`;
      if (skipped.length) {
        toast.warning(`${summary} · skipped ${skipped.length}`, {
          description: skipped.slice(0, 3).join(" · "), duration: 8000,
        });
      } else toast.success(summary);
    } finally {
      if (batch.current === token) cancelImport();
    }
  }

  const placeImage = React.useCallback(async (file: File, slideId: string, point?: { x: number; y: number }) => {
    if (exportRunningRef.current) return;
    const generation = importGeneration.current;
    const project = latestState.current;
    const slide = project.slidesByDevice[project.device]?.find((s) => s.id === slideId);
    if (!slide || isFeatureGraphic(slide, project.device)) return void toast("This screen doesn't take image layers.");
    const current = () => generation === importGeneration.current && !exportRunningRef.current &&
      latestActiveSlideId.current === slideId && latestState.current.orientation === project.orientation;
    try {
      const image = await importImage(file, current);
      if (!image || !current()) return;
      const canvas = canvasSize(project.device, project.orientation);
      const { cW, cH } = canvas;
      const scale = Math.min(1, 0.8 * cW / image.w, 0.8 * cH / image.h);
      const width = image.w * scale;
      const height = image.h * scale;
      const x = (point?.x ?? cW / 2) - width / 2;
      const y = (point?.y ?? cH / 2) - height / 2;
      addCopy(slideId, (target, device, orientation, within) => pasteElement(target, {
        kind: "image", canvas,
        element: { id: "", src: image.src, fit: "contain", transform: { x, y, width, height } },
      }, device, orientation, within));
    } catch (error) {
      if (current()) toast.error(error instanceof Error ? error.message : "Image import failed");
    }
  }, [addCopy, exportRunningRef]);

  React.useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (exportRunningRef.current || !ownsClipboard(event) || event.defaultPrevented || !event.clipboardData) return;
      const raw = event.clipboardData.getData(ELEMENT_CLIPBOARD_TYPE);
      const copied = raw ? parseElement(raw) : null;
      if (copied) {
        event.preventDefault();
        pasteCopiedElement(copied);
        return;
      }
      const files = event.clipboardData.files;
      if (!currentSlideId || !files.length || !files[0].type.startsWith("image/")) return;
      event.preventDefault();
      if (files.length > 1) return void toast.error("Paste one image at a time");
      void placeImage(files[0], currentSlideId);
    }

    // Chrome otherwise navigates away from the project on a missed drop.
    // Picker and canvas handlers run first. Text and internal drags stay native.
    function preventFileNavigation(event: DragEvent) {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      if (event.type === "dragover") event.dataTransfer.dropEffect = "none";
      else toast("Drop on Screens to add screens, on the canvas for a layer, or on a screenshot picker");
    }
    document.addEventListener("paste", onPaste);
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      document.removeEventListener("paste", onPaste);
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, [currentSlideId, exportRunningRef, pasteCopiedElement, placeImage]);

  const moveElement = React.useCallback((
    slideId: string, elementId: ElementId, move: ScreenAlignment | { dx: number; dy: number },
  ) => {
    setState((prev) => {
      const slides = prev.slidesByDevice[prev.device] || [];
      const index = slides.findIndex((slide) => slide.id === slideId);
      const slide = slides[index];
      const current = slide && getElementTransform(slide, prev.device, prev.orientation, elementId);
      if (!slide || !current) return prev;
      const bounds = placementBounds(prev, index, canLeaveScreen(elementId, prev.connectedCanvas));
      const next = typeof move === "string"
        ? alignedToScreen(current, move, canvasSize(prev.device, prev.orientation).cW, bounds)
        : nudged(current, move.dx, move.dy, bounds);
      if (next.x === current.x && next.y === current.y) return prev;
      return updateSlideIn(prev, slideId, (s) => withElementTransform(s, elementId, next));
    }, typeof move === "string" ? { screen: slideId } : { screen: slideId, editKey: JSON.stringify(["nudge", slideId, elementId]) });
  }, [setState]);

  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inTextField = isTextEditable(target);
      const inControl =
        inTextField || (!!target && (target.tagName === "INPUT" || target.tagName === "SELECT"));
      if (exportRunningRef.current || e.defaultPrevented) return;
      // Radix menus/dialogs and dnd-kit own keyboard navigation while active.
      if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-roledescription="sortable"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!inControl && mod && !e.altKey && !e.shiftKey && !e.isComposing && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFinderOpen(true);
        return;
      }
      if (target?.closest('[role="combobox"], [role="tablist"]')) return;

      if (e.key === "Escape") {
        setSelectedElement(null);
        if (target && "blur" in target && typeof target.blur === "function") target.blur();
        return;
      }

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
      if (selected && mod && !e.shiftKey && !e.isComposing && !e.getModifierState("AltGraph") &&
          (e.code === "BracketLeft" || e.code === "BracketRight")) {
        e.preventDefault();
        const forward = e.code === "BracketRight";
        const direction = e.altKey ? (forward ? "front" : "back") : (forward ? "up" : "down");
        setState((prev) => {
          const slide = prev.slidesByDevice[prev.device]?.find((s) => s.id === selected.slideId);
          const patch = slide && restack(slide, prev.device, prev.orientation, selected.elementId, direction);
          return patch ? updateSlideIn(prev, selected.slideId, () => patch) : prev;
        }, { screen: selected.slideId });
        return;
      }
      if (selected && !mod && !e.altKey && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = nudgeStep(canvasSize(state.device, state.orientation).cW, e.shiftKey);
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        moveElement(selected.slideId, selected.elementId, { dx, dy });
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
          // With a text or image overlay selected, ⌘D copies that; otherwise the screen.
          if (selected && isCopyable(selected.elementId)) duplicateSelectedElement(selected.elementId);
          else duplicateSlide(activeSlide.id);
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
  }, [activeSlide, currentSlides, setActiveSlideId, setSelectedElement, duplicateSlide, duplicateSelectedElement, deleteSlide, selectedElement, removeElement, moveElement, setState, state.device, state.orientation, exportRunningRef, undo, redo]);

  // The toolbar is memoised: these stay the same functions between edits, so
  // typing on the canvas doesn't re-render its menus.
  const toolbarActions = React.useMemo(() => ({
    setAppName: (appName: string) => setState((p) => ({ ...p, appName }), { editKey: "appName" }),
    setThemeId: (themeId: string) => setState((p) => ({ ...p, themeId })),
    setConnectedCanvas: (connectedCanvas: boolean) => setState((p) => ({ ...p, connectedCanvas })),
    setScene: (scene: Scene | undefined) => setState((p) => ({ ...p, scene }), { editKey: "scene" }),
    setFontId: (fontId: ScreenshotFontId) => setState((p) => ({ ...p, fontId })),
    setImportedFont: (importedFont: ImportedFont) => setState((p) => ({ ...p, fontId: "self-hosted", importedFont })),
    setLocale: (locale: string) => setState((p) => ({ ...p, locale }), { history: false }),
    onAddLocale: (code: string) => {
      setState((p) => withLocale(p, code), { coalesce: false });
      toast.success(`Added ${localeName(code)}`, { description: "Screens use existing copy until you add translations." });
    },
    onRemoveLocale: (code: string) => {
      setState((p) => withoutLocale(p, code), { coalesce: false });
      toast(`Removed ${localeName(code)}`, { description: "Its copy went with it. Undo brings both back." });
    },
    setDevice: (device: Device) => setState((p) => openDevice(p, device), { history: false }),
    // A Duo orientation is its own deck: switching opens it rather than
    // re-laying out the current one, so both compositions survive.
    setOrientation: (orientation: Orientation) =>
      setState((p) => ({ ...p, orientation, device: deviceForOrientation(p.device, orientation) }), { history: false }),
    onReviewTranslations: () => setReviewOpen(true),
    onOpenStyleLab: () => setStyleLabOpen(true),
    onLoadImages: async () => {
      const project = latestState.current;
      const paths = [...new Set(ALL_DEVICES.flatMap((device) => deckAssetPaths(project, device)))];
      setLoadingImages(true);
      const id = toast.loading("Loading all project images…");
      try {
        await preloadImages(paths, { retryFailed: true });
        if (paths.some(didFail)) toast.error("Some images are missing. Check your connection and try again.", { id });
        else toast.success("All project images loaded for this tab", { id });
      } finally {
        setLoadingImages(false);
      }
    },
    onExport: (scope: "deck" | "screen" | "all") => {
      const slideId = latestActiveSlideId.current;
      if (scope !== "screen") void exportDeck(latestState.current, { kind: scope });
      else if (slideId) void exportDeck(latestState.current, { kind: "screen", slideId });
      else toast.error("No screen selected");
    },
    onResetAll: () => {
      cancelImport();
      reset();
      setActiveIds({});
      toast.success("Reset all devices to defaults");
    },
    onResetDevice: () => {
      const { device } = latestState.current;
      cancelImport();
      resetDevice(device);
      setActiveIds((prev) => ({ ...prev, [device]: null }));
      toast.success(`Reset ${device} to defaults`);
    },
  }), [setState, exportDeck, reset, resetDevice, cancelImport]);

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

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <Toaster position="bottom-center" richColors closeButton theme={dark ? "dark" : "light"} />
      <Toolbar
        {...toolbarActions}
        loadingImages={loadingImages}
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
        savedAt={savedAt}
        saveError={saveError}
        onRetrySave={retrySave}
        conflict={conflict}
        onResolveConflict={resolveConflict}
        busy={busy}
        appearance={appearance}
        setAppearance={setAppearance}
      />

      {reviewOpen && (
        <TranslationReview
          device={state.device}
          slides={currentSlides}
          locales={state.locales}
          locale={state.locale}
          onLocale={toolbarActions.setLocale}
          onClose={() => setReviewOpen(false)}
          onSelect={setActiveSlideId}
          onChange={patchLocalized}
          onOverlayChange={patchTextElementText}
        />
      )}
      {exportStatus}
      <div
        inert={busy}
        aria-busy={busy}
        className={cn("relative flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden", phone ? "overflow-hidden" : "overflow-y-auto")}
      >
        <aside aria-label="Screens" className="lg:w-72 w-full shrink-0 border-r bg-card lg:max-h-none max-h-64 overflow-hidden">
          <Sidebar
            finder={
              <ScreenFinder
                state={state}
                activeId={activeSlide?.id}
                open={finderOpen}
                onOpenChange={setFinderOpen}
                onSelect={(device, id) => {
                  setSelectedElement(null);
                  revealScreen(device, id);
                  if (device !== state.device) toolbarActions.setDevice(device);
                }}
              />
            }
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
            onAdd={() => appendScreens([newSlide(DEVICES[state.device].newSlideLayout, state.locales)])}
            progress={progress}
            onCancelImport={cancelImport}
            onImport={importScreens}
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
              onDropImage={placeImage}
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
                { screen: activeSlide.id, editKey: JSON.stringify([selectedElement?.elementId, Object.keys(patch)]),
                  coalesce: patch.layout === undefined && patch.layoutZ === undefined })}
              onUpdate={(update, key) => updateSlide(activeSlide.id, update, key)}
              onRemoveElement={removeElement}
              onAlignElement={(id, direction) => moveElement(activeSlide.id, id, direction)}
              onDuplicateElement={duplicateSelectedElement}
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

function ownsClipboard(event: ClipboardEvent) {
  const target = event.target as HTMLElement | null;
  return !isTextEditable(target) && !target?.closest?.('[role="dialog"], [role="alertdialog"]');
}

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
