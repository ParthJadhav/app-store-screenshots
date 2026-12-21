"use client";
import * as React from "react";
import { Columns3, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DEVICES, canvasSize, centredCrop, creativeSpec, isCreative } from "@/lib/devices";
import { layoutLabel } from "@/lib/layouts";
import type {
  Device,
  ElementId,
  ElementTransform,
  Orientation,
  Scene,
  SelectedElement,
  Slide,
  Theme,
} from "@/lib/types";
import { DeckCanvas, SlideCanvas } from "./slide-canvas";
import { useCanvasPan } from "./use-canvas-pan";
import { Zoomed } from "./zoomed";

type Props = {
  slides: Slide[];
  activeSlideId: string | null;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily: string;
  connectedCanvas: boolean;
  scene?: Scene;
  selectedElement: SelectedElement | null;
  onDropImage: (file: File, slideId: string, point: { x: number; y: number }) => void;
  onActiveSlideChange: (id: string) => void;
  onLabelChange: (slideId: string, v: string) => void;
  onHeadlineChange: (slideId: string, v: string) => void;
  onTextElementTextChange: (slideId: string, id: string, v: string) => void;
  onElementChange: (slideId: string, id: ElementId, t: ElementTransform) => void;
  onRemoveElement: (id: ElementId) => void;
  onSelectElement: (element: SelectedElement | null) => void;
};

// Zoom is a multiple of the scale that fits one screen in the stage.
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const clampZoom = (value: number, minimum: number) => Math.min(MAX_ZOOM, Math.max(minimum, value));

// Fits one full-resolution screen inside the viewport while keeping the whole
// deck horizontally scrollable as one connected canvas.
export function PreviewStage({
  slides,
  activeSlideId,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  connectedCanvas,
  scene,
  selectedElement,
  onActiveSlideChange,
  onDropImage,
  onLabelChange,
  onHeadlineChange,
  onTextElementTextChange,
  onElementChange,
  onSelectElement,
  onRemoveElement,
}: Props) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  useCanvasPan(scrollerRef);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const suppressNextActiveScreenPanRef = React.useRef(false);
  const [dropIndex, setDropIndex] = React.useState<number | null>(null);
  const [zoomSetting, setZoom] = React.useState<number | "all">(1);
  // Stage padding around the deck: roomy on desktop, tight on phones where
  // every pixel of the short stage should go to the screens themselves.
  const [stage, setStage] = React.useState({ width: 0, height: 0 });
  const pad = stage.width < 640 ? 16 : 48;
  const { cW, cH } = canvasSize(device, orientation);
  const totalW = Math.max(1, slides.length) * cW;
  const availableWidth = Math.max(1, stage.width - pad * 2);
  const fitScale = Math.max(0.01, Math.min(availableWidth / cW, (stage.height - pad * 2) / cH));
  // Keep fitting when the inspector resizes the stage or screens are added.
  // Manual zoom can always reach the whole strip, even on a long deck.
  const deckZoom = Math.min(1, availableWidth / (totalW * fitScale));
  const minZoom = Math.min(MIN_ZOOM, deckZoom);
  const zoom = zoomSetting === "all" ? deckZoom : clampZoom(zoomSetting, minZoom);
  const scale = fitScale * zoom;
  const activeIndex = Math.max(0, slides.findIndex((slide) => slide.id === activeSlideId));
  const activeSlide = slides[activeIndex] || slides[0] || null;
  const activeId = activeSlide?.id;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setStage({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Another deck has another canvas size: start it at fit.
  const deck = `${device}/${orientation}`;
  const [zoomDeck, setZoomDeck] = React.useState(deck);
  if (zoomDeck !== deck) {
    setZoomDeck(deck);
    setZoom(1);
  }

  const panToActiveScreen = React.useCallback((nextScale: number) => {
    const scroller = scrollerRef.current;
    if (!scroller || !activeId) return;
    const screenLeft = pad + activeIndex * cW * nextScale;
    const screenWidth = cW * nextScale;
    const targetLeft = Math.max(0, screenLeft - (scroller.clientWidth - screenWidth) / 2);
    scroller.scrollTo({ left: targetLeft, behavior: "smooth" });
  }, [activeIndex, activeId, cW, pad]);

  // Zoom around a point on screen (the cursor, or the middle of a pinch) so
  // the detail under it stays put instead of the view jumping to the active screen.
  const zoomRef = React.useRef(zoom);
  React.useLayoutEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const zoomAnchor = React.useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  const zoomAt = React.useCallback((factor: number, clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const next = clampZoom(zoomRef.current * factor, minZoom);
    if (!canvas || next === zoomRef.current) return;
    const box = canvas.getBoundingClientRect();
    // The point under the pointer, as a fraction of the deck.
    zoomAnchor.current = {
      x: box.width ? (clientX - box.left) / box.width : 0.5,
      y: box.height ? (clientY - box.top) / box.height : 0.5,
      clientX,
      clientY,
    };
    suppressNextActiveScreenPanRef.current = true;
    zoomRef.current = next;
    setZoom(next);
  }, [minZoom]);

  React.useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const scroller = scrollerRef.current;
    const canvas = canvasRef.current;
    zoomAnchor.current = null;
    if (!anchor || !scroller || !canvas) return;
    const box = canvas.getBoundingClientRect();
    scroller.scrollLeft += box.left + anchor.x * box.width - anchor.clientX;
    scroller.scrollTop += box.top + anchor.y * box.height - anchor.clientY;
  }, [scale]);

  React.useEffect(() => {
    if (suppressNextActiveScreenPanRef.current) {
      suppressNextActiveScreenPanRef.current = false;
      return;
    }
    panToActiveScreen(scale);
  }, [panToActiveScreen, scale]);

  // Ctrl/⌘ + wheel (which is also what a trackpad pinch sends) and two-finger
  // pinch zoom the canvas. Without this the browser zooms the whole page.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // Line/page deltas (mouse wheels on some platforms) are coarser than pixels.
      const delta = event.deltaMode === 0 ? event.deltaY : event.deltaY * 30;
      // Capped so one notch of a mouse wheel (deltaY 100) is a ~20% step, like a pinch.
      zoomAt(Math.exp(-Math.max(-20, Math.min(20, delta)) * 0.01), event.clientX, event.clientY);
    };
    let pinch: number | null = null;
    const spread = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const onTouchStart = (event: TouchEvent) => {
      pinch = event.touches.length === 2 ? spread(event.touches) : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const next = spread(event.touches);
      // Both fingers can land in one event, with no second touchstart to measure from.
      if (pinch === null) pinch = next;
      if (!pinch || !next) return;
      zoomAt(
        next / pinch,
        (event.touches[0].clientX + event.touches[1].clientX) / 2,
        (event.touches[0].clientY + event.touches[1].clientY) / 2,
      );
      pinch = next;
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [zoomAt]);

  // Selecting a screen by clicking it on the canvas must not scroll it away
  // from under the pointer. Read through a ref so the handler stays stable.
  const activeSlideIdRef = React.useRef(activeSlideId);
  React.useLayoutEffect(() => {
    activeSlideIdRef.current = activeSlideId;
  }, [activeSlideId]);
  const handleCanvasActiveSlideChange = React.useCallback(
    (id: string) => {
      if (id !== activeSlideIdRef.current) {
        suppressNextActiveScreenPanRef.current = true;
      }
      onActiveSlideChange(id);
    },
    [onActiveSlideChange],
  );

  function dropTarget(event: React.DragEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / scale;
    const y = (event.clientY - rect.top) / scale;
    const index = Math.floor(x / cW);
    if (!slides[index] || y < 0 || y >= cH) return null;
    return { index, x: x - index * cW, y };
  }

  // Stable while its handlers are, so memoised screens skip re-rendering.
  const edit = React.useMemo(
    () => ({
      onLabelChange,
      onHeadlineChange,
      onTextElementTextChange,
      onElementChange,
      onSelectElement,
      onRemoveElement,
      onSelectScreen: handleCanvasActiveSlideChange,
    }),
    [onLabelChange, onHeadlineChange, onTextElementTextChange, onElementChange, onSelectElement, onRemoveElement, handleCanvasActiveSlideChange],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-[radial-gradient(70%_70%_at_50%_35%,hsl(var(--background))_0%,hsl(var(--muted))_100%)]"
    >
      <div ref={scrollerRef} className="flex h-full w-full overflow-auto" style={{ padding: pad }}>
        <div
          ref={canvasRef}
          data-editor-canvas
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDropIndex(dropTarget(event)?.index ?? null);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndex(null);
          }}
          onDrop={(event) => {
            setDropIndex(null);
            const files = event.dataTransfer.files;
            if (!files.length) return;
            event.preventDefault();
            if (files.length !== 1) return void toast.error("Drop one image at a time");
            const target = dropTarget(event);
            if (!target) return;
            const slideId = slides[target.index].id;
            handleCanvasActiveSlideChange(slideId);
            onDropImage(files[0], slideId, target);
          }}
          style={{
            margin: "auto",
            width: totalW * scale,
            height: cH * scale,
            position: "relative",
            flexShrink: 0,
            filter: "drop-shadow(0 32px 42px rgba(15, 23, 42, 0.18))",
          }}
        >
          <div
            style={{
              width: totalW,
              height: cH,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            <DeckCanvas
              slides={slides}
              device={device}
              orientation={orientation}
              theme={theme}
              locale={locale}
              appName={appName}
              appIcon={appIcon}
              fontFamily={fontFamily}
              connectedCanvas={connectedCanvas}
              scene={scene}
              editable
              previewScale={scale}
              selectedElement={selectedElement}
              activeSlideId={activeSlide?.id || null}
              showGuides
              edit={edit}
            />
          </div>
          {dropIndex !== null && (
            <div
              className="pointer-events-none absolute inset-y-0 z-10 grid place-items-center bg-primary/10 ring-2 ring-inset ring-primary"
              style={{ left: dropIndex * cW * scale, width: cW * scale }}
            >
              <span className="rounded-md bg-background px-3 py-2 text-sm shadow">Drop to add image layer</span>
            </div>
          )}
        </div>
      </div>

      <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs text-muted-foreground shadow-xs backdrop-blur-sm">
        <span className="font-medium text-foreground">{DEVICES[device].label}</span>
        {activeSlide && (
          <>
            <span aria-hidden>·</span>
            <span>Screen {activeIndex + 1}</span>
            <span aria-hidden>·</span>
            <span>{layoutLabel(activeSlide.layout, device)}</span>
          </>
        )}
        {orientation === "landscape" && (
          <>
            <span aria-hidden>·</span>
            <span>landscape</span>
          </>
        )}
        {!connectedCanvas && (
          <>
            <span aria-hidden>·</span>
            <span>isolated</span>
          </>
        )}
      </div>

      {isCreative(device) && creativeSpec(device).crops.length > 0 && activeSlide && (
        <PlacementPreviews
          slide={activeSlide}
          index={activeIndex}
          count={slides.length}
          device={device}
          orientation={orientation}
          theme={theme}
          locale={locale}
          appName={appName}
          appIcon={appIcon}
          fontFamily={fontFamily}
          scene={scene}
        />
      )}

      <div className="absolute bottom-4 right-4 flex items-center gap-1.5 rounded-md bg-background/85 px-1.5 py-1 text-xs tabular-nums text-muted-foreground shadow-xs backdrop-blur-sm">
        <span className="px-1 max-sm:hidden">{slides.length}× {cW}×{cH}</span>
        <span aria-hidden className="text-border max-sm:hidden">|</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 lg:h-6 lg:w-6"
          onClick={() => setZoom(clampZoom(Number((zoom - 0.1).toFixed(2)), minZoom))}
          disabled={zoom <= minZoom}
          title="Zoom out (Ctrl/⌘ + scroll, or pinch)"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <span className="min-w-10 text-center">{scale < 0.005 ? "<1" : (scale * 100).toFixed(0)}%</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 lg:h-6 lg:w-6"
          onClick={() => setZoom(clampZoom(Number((zoom + 0.1).toFixed(2)), minZoom))}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom in (Ctrl/⌘ + scroll, or pinch)"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 lg:h-6 lg:w-6"
          onClick={() => {
            setZoom(1);
            panToActiveScreen(fitScale);
          }}
          title="Fit active screen (pan with Space + drag or middle mouse)"
          aria-label="Fit active screen"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </Button>
        {slides.length > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 aria-pressed:bg-accent aria-pressed:text-accent-foreground lg:h-6 lg:w-6"
            onClick={() => setZoom(zoomSetting === "all" ? 1 : "all")}
            aria-pressed={zoomSetting === "all"}
            title={zoomSetting === "all" ? "Return to active screen" : "Fit all screens"}
            aria-label="Fit all screens"
          >
            <Columns3 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

// How the active universal creative reads in each App Store placement, using
// the same estimated crops as the canvas guides. Rendered like an export.
function PlacementPreviews({
  slide,
  index,
  count,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  scene,
}: {
  slide: Slide;
  index: number;
  count: number;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily: string;
  scene?: Scene;
}) {
  const { cW, cH } = canvasSize(device, orientation);
  const crops = isCreative(device) ? creativeSpec(device).crops : [];
  return (
    <div
      aria-label="Placement previews"
      className="pointer-events-none absolute bottom-4 left-4 hidden items-end gap-3 rounded-md bg-background/85 p-2 shadow-xs backdrop-blur-sm md:flex"
    >
      {crops.map((crop) => {
        const r = centredCrop(cW, cH, crop.aspect);
        const width = crop.aspect > 2 ? 240 : 150;
        const k = width / r.w;
        return (
          <figure key={crop.label} className="stack-1">
            <div className="relative overflow-hidden rounded-sm ring-1 ring-black/10" style={{ width, height: r.h * k }}>
              <Zoomed zoom={k} style={{ left: -r.x, top: -r.y, width: cW, height: cH }}>
                <SlideCanvas
                  slide={slide}
                  device={device}
                  orientation={orientation}
                  theme={theme}
                  locale={locale}
                  appName={appName}
                  appIcon={appIcon}
                  fontFamily={fontFamily}
                  scene={scene}
                  stripIndex={index}
                  stripCount={count}
                  hideEmpty
                />
              </Zoomed>
            </div>
            <figcaption className="text-xs text-muted-foreground">{crop.label.replace(" crop", "")} (estimated crop)</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
