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
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Device, Orientation, Scene, Slide, Theme } from "@/lib/types";
import { DEVICES } from "@/lib/devices";
import { newSlide } from "@/lib/defaults";
import { SlideThumb } from "./slide-thumb";

type Props = {
  slides: Slide[];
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
  onAdd: (slide: Slide) => void;
};

export function Sidebar({
  slides,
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
}: Props) {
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
    <div className="grid h-full grid-cols-[1fr_auto] lg:flex lg:flex-col">
      <div className="p-3 max-lg:py-2 lg:border-b">
        <h2 className="text-sm font-semibold">Screens</h2>
        <p className="text-xs text-muted-foreground">
          {slides.length} screen{slides.length === 1 ? "" : "s"} · {DEVICES[device].platform === "harmonyos" ? "3–5 for AppGallery" : "drag to reorder"}
        </p>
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
                  onSelect={() => onSelect(slide.id)}
                  onDelete={() => onDelete(slide.id)}
                  onDuplicate={() => onDuplicate(slide.id)}
                />
              ))}
              {slides.length === 0 && (
                <div className="rounded-lg border border-dashed p-6 text-center">
                  <p className="text-xs font-medium text-foreground">No screens yet</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Click <span className="font-semibold">Add screen</span> to get started.
                  </p>
                </div>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      <div className="self-center bg-card px-3 py-2 lg:self-stretch lg:border-t lg:py-3">
        <Button
          type="button"
          className="w-full max-lg:h-8 max-lg:text-xs"
          variant="default"
          onClick={() =>
            onAdd(
              newSlide(DEVICES[device].newSlideLayout),
            )
          }
          disabled={disabled}
        >
          <Plus className="h-4 w-4" /> Add screen
        </Button>
      </div>
    </div>
  );
}
