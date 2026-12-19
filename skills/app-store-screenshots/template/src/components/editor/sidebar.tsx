"use client";
import * as React from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  horizontalListSortingStrategy,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Images, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Device, Orientation, Scene, Slide, Theme } from "@/lib/types";
import { UPLOADED_ASSETS } from "@/lib/uploaded-assets";
import { SlideThumb } from "./slide-thumb";

type Props = {
  slides: Slide[];
  finder: React.ReactNode;
  activeId: string | null;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily?: string;
  connectedCanvas: boolean;
  scene?: Scene;
  disabled?: boolean;
  onReorder: (next: Slide[]) => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onAdd: () => void;
  onImport: (files: File[]) => void;
  onCancelImport: () => void;
  progress: string | null;
};

// Decks up to this long draw every thumbnail. Longer ones keep every row (so
// reordering and keyboard navigation are unchanged) but only draw the
// miniature screens near the visible part of the list.
const WINDOW_FROM = 16;
const WINDOW_MARGIN = "600px";

/** Ids of the rows in or near view, or null until the list has been measured. */
function useRowsInView(list: React.RefObject<HTMLDivElement | null>, order: string, enabled: boolean) {
  const [inView, setInView] = React.useState<ReadonlySet<string> | null>(null);
  React.useEffect(() => {
    const root = list.current;
    if (!enabled || !root) return;
    const observer = new IntersectionObserver((entries) => {
      setInView((prev) => {
        const next = new Set(prev);
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.slideId;
          if (!id) continue;
          if (entry.isIntersecting) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    }, { root, rootMargin: WINDOW_MARGIN });
    for (const row of root.querySelectorAll("[data-slide-id]")) observer.observe(row);
    return () => observer.disconnect();
    // `order` changes when a screen is added, removed or moved: observe the new rows.
  }, [list, order, enabled]);
  return enabled ? inView : null;
}

export function Sidebar({
  slides,
  finder,
  activeId,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  connectedCanvas,
  scene,
  disabled,
  onReorder,
  onSelect,
  onDelete,
  onDuplicate,
  onAdd,
  onImport,
  onCancelImport,
  progress,
}: Props) {
  const picker = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const canImport = !disabled && !progress && device !== "feature-graphic";
  const [compact, setCompact] = React.useState(false);
  const strip = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const query = window.matchMedia("(width < 64rem)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Keep the selection visible without scrolling the entire editor on phones.
  const activeIndex = slides.findIndex(slide => slide.id === activeId);
  React.useEffect(() => {
    const list = strip.current;
    const item = list?.querySelector('[aria-current="true"]')?.parentElement;
    if (!list || !item) return;
    const card = item.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    if (compact) {
      if (card.left < view.left || card.right > view.right)
        list.scrollLeft += card.left - view.left - (view.width - card.width) / 2;
    } else {
      if (card.top < view.top) list.scrollTop += card.top - view.top - 8;
      if (card.bottom > view.bottom) list.scrollTop += card.bottom - view.bottom + 8;
    }
  }, [activeId, activeIndex, compact]);

  const windowed = slides.length > WINDOW_FROM;
  const inView = useRowsInView(strip, slides.map((slide) => slide.id).join("|"), windowed);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = slides.findIndex((s) => s.id === active.id);
    const newIdx = slides.findIndex((s) => s.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    onReorder(arrayMove(slides, oldIdx, newIdx));
  };

  return (
    <div
      className="relative grid h-full grid-cols-[1fr_auto] lg:flex lg:flex-col"
      onDragOver={(event) => {
        if (!canImport || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        setDragging(false);
        if (!canImport || !event.dataTransfer.files.length) return;
        event.preventDefault();
        onImport(Array.from(event.dataTransfer.files));
      }}
    >
      {dragging && canImport && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-background/90 text-sm font-medium ring-2 ring-inset ring-primary">
          Drop to add screens
        </div>
      )}
      <div className="flex items-center justify-between gap-2 py-2 pl-3 lg:border-b lg:p-3">
        <div>
          <h2 className="text-sm font-semibold">Screens</h2>
          <p className="text-xs text-muted-foreground">
            {slides.length} screen{slides.length === 1 ? "" : "s"}<span className="hidden min-[420px]:inline"> · drag to reorder</span>
          </p>
        </div>
        {finder}
      </div>

      <div ref={strip} className="col-span-2 flex-1 overflow-auto p-2 max-lg:order-last max-lg:border-t">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={slides.map((s) => s.id)} strategy={compact ? horizontalListSortingStrategy : verticalListSortingStrategy}>
            <div className="flex gap-1.5 lg:flex-col">
              {slides.map((slide, i) => (
                <SlideThumb
                  key={slide.id}
                  slide={slide}
                  slides={slides}
                  index={i}
                  compact={compact}
                  active={slide.id === activeId}
                  device={device}
                  orientation={orientation}
                  theme={theme}
                  locale={locale}
                  appName={appName}
                  appIcon={appIcon}
                  fontFamily={fontFamily}
                  connectedCanvas={connectedCanvas}
                  scene={scene}
                  // The open screen is always drawn: a screen just added is scrolled to
                  // before the list has been measured again. Until the first
                  // measurement, so is the top of the list.
                  preview={!windowed || slide.id === activeId || (inView ? inView.has(slide.id) : i < WINDOW_FROM)}
                  onSelect={onSelect}
                  onDelete={onDelete}
                  onDuplicate={onDuplicate}
                />
              ))}
              {slides.length === 0 && (
                <div className="rounded-lg border border-dashed p-6 text-center">
                  <p className="text-xs font-medium text-foreground">No screens yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Click <span className="font-semibold">Add screen</span> to get started.
                  </p>
                </div>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <div className="flex items-center gap-2 self-center bg-card px-3 py-2 lg:self-stretch lg:border-t lg:py-3">
        <Button
          type="button"
          className="flex-1 max-lg:h-8 max-lg:px-2 max-lg:text-xs"
          onClick={onAdd}
          disabled={disabled}
        >
          <Plus className="h-4 w-4" /> Add screen
        </Button>
        {device !== "feature-graphic" && (
          <>
            <input
              key={device}
              ref={picker}
              hidden
              type="file"
              multiple
              accept={Object.values(UPLOADED_ASSETS.image.types).join(",")}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length) onImport(files);
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="px-3 max-lg:size-8 max-lg:p-0"
              aria-label={progress ? "Cancel import" : "Import screenshots"}
              title={progress ? "Cancel import" : "Add one screen for each PNG or JPEG"}
              disabled={disabled}
              onClick={() => progress ? onCancelImport() : picker.current?.click()}
            >
              {progress ? <X /> : <Images />}
              <span className="max-lg:sr-only" aria-live="polite">{progress ?? "Import"}</span>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
