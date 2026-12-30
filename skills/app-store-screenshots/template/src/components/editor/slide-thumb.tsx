"use client";
import * as React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Copy, GripVertical, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canvasSize } from "@/lib/devices";
import { layoutLabel } from "@/lib/layouts";
import { pickText } from "@/lib/locale";
import type { Device, Orientation, Scene, Slide, Theme } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeckCanvas, SlideCanvas } from "./slide-canvas";
import { Zoomed } from "./zoomed";

type Props = {
  slide: Slide;
  slides: Slide[];
  index: number;
  active: boolean;
  compact: boolean;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily?: string;
  connectedCanvas: boolean;
  scene?: Scene;
  /** False while the row is far outside a long list: the row stays, its drawing waits. */
  preview: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
};

const OWN_PROPS = [
  "slide", "index", "active", "compact", "device", "orientation", "theme", "locale", "appName", "appIcon",
  "fontFamily", "connectedCanvas", "scene", "preview", "onSelect", "onDelete", "onDuplicate",
] as const satisfies readonly (keyof Props)[];

// `slides` is a new array after every edit. A thumbnail only draws its own
// screen (and, on a connected canvas, what its neighbours push across the
// edges), so editing one screen re-renders one or three rows, not all of them.
function sameThumb(a: Props, b: Props) {
  if (OWN_PROPS.some((key) => a[key] !== b[key]) || a.slides.length !== b.slides.length) return false;
  if (!a.connectedCanvas) return true;
  return a.slides[a.index - 1] === b.slides[b.index - 1] && a.slides[a.index + 1] === b.slides[b.index + 1];
}

export const SlideThumb = React.memo(function SlideThumb({
  slide,
  slides,
  index,
  active,
  compact,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  connectedCanvas,
  scene,
  preview,
  onSelect,
  onDelete,
  onDuplicate,
}: Props) {
  const headline = pickText(slide.headline, locale).replace(/\s*\n\s*/g, " ").trim();
  const label = pickText(slide.label, locale);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slide.id,
  });

  const { cW, cH } = canvasSize(device, orientation);
  const thumbWidth = compact ? 36 : 60;
  const aspect = cW / cH;
  const tileH = Math.max(34, Math.min(120, Math.round(thumbWidth / aspect)));
  // A second headline line must fit beside what already sets the row's height: the thumbnail
  // or the two buttons. A labelled row with a landscape thumbnail has room for one.
  const twoLines = compact || !label || tileH >= 66;
  const scale = thumbWidth / cW;
  const start = connectedCanvas ? Math.max(0, index - 1) : index;
  const visibleSlides = connectedCanvas ? slides.slice(start, Math.min(slides.length, index + 2)) : [slide];
  const localIndex = index - start;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-slide-id={slide.id}
      className={cn(
        "group relative flex shrink-0 items-stretch gap-2 max-lg:w-64 rounded-lg border bg-card p-1.5 transition-all hover:border-foreground/30 hover:bg-accent",
        active && "border-selection bg-selection/5 ring-1 ring-selection dark:bg-selection/15",
      )}
    >
      <button
        type="button"
        className="hit-area flex w-5 touch-none cursor-grab lg:w-3 items-center justify-center text-muted-foreground/60 hover:text-foreground focus-visible:text-foreground focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring active:cursor-grabbing"
        {...attributes}
        {...listeners}
        aria-label={`Reorder screen ${index + 1} (press space, then arrow keys)`}
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <button
        type="button"
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(slide.id)}
        className="flex flex-1 items-center gap-3 overflow-hidden text-left"
      >
        <div
          aria-hidden
          className="relative shrink-0 overflow-hidden rounded border bg-muted"
          style={{ width: thumbWidth, height: tileH }}
        >
          {preview && (
            <Zoomed
              zoom={scale}
              style={{ width: cW * visibleSlides.length, height: cH, left: -localIndex * cW, pointerEvents: "none" }}
            >
              {connectedCanvas ? (
                <DeckCanvas
                  slides={visibleSlides}
                  device={device}
                  orientation={orientation}
                  theme={theme}
                  locale={locale}
                  appName={appName}
                  appIcon={appIcon}
                  fontFamily={fontFamily}
                  connectedCanvas
                  editable={false}
                  scene={scene}
                  cropIndex={localIndex}
                  stripStart={start}
                  stripCount={slides.length}
                />
              ) : (
                <SlideCanvas
                  slide={slide}
                  device={device}
                  orientation={orientation}
                  theme={theme}
                  locale={locale}
                  appName={appName}
                  appIcon={appIcon}
                  fontFamily={fontFamily}
                  editable={false}
                  scene={scene}
                  stripIndex={index}
                  stripCount={slides.length}
                />
              )}
            </Zoomed>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-muted-foreground">
            <span className="sr-only">Screen </span>
            {`${index + 1} · ${layoutLabel(slide.layout, device)}`}
          </span>
          <span className={cn("text-sm font-medium leading-[1.2]", twoLines ? "line-clamp-2 break-words" : "truncate")}>
            {headline || (
              <em className="font-normal text-muted-foreground">Untitled</em>
            )}
          </span>
          {label ? (
            <span className="truncate text-xs uppercase tracking-wide text-muted-foreground">
              {label}
            </span>
          ) : null}
        </div>
      </button>

      {/* Keep actions discoverable on touch tablets as well as phones. */}
      <div className="flex flex-col items-center justify-center gap-0.5 opacity-60 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 lg:h-6 lg:w-6"
          onClick={() => onDuplicate(slide.id)}
          aria-label={`Duplicate screen ${index + 1}`}
          title="Duplicate screen"
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 lg:h-6 lg:w-6 hover:text-destructive"
          onClick={() => onDelete(slide.id)}
          aria-label={`Delete screen ${index + 1}`}
          title="Delete screen (undoable)"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}, sameThumb);
