"use client";
import * as React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { settleSheet, sheetHeights, stepSheet, type Detent } from "@/lib/sheet";
import { cn } from "@/lib/utils";

// Movement below this is a tap on the handle, not a drag.
const DRAG_SLOP = 4;

type Props = {
  /** Dock the panel to the bottom as a sheet (phones) instead of laying it out in the page. */
  sheet: boolean;
  label: string;
  /** Short note shown beside the label, e.g. the locale being edited. */
  meta?: string;
  children: React.ReactNode;
};

/**
 * The inspector's container. On a phone it is a bottom sheet: the canvas stays
 * on screen above it while you edit, and the handle drags or taps it between
 * put away, a little under half the screen, and nearly all of it.
 */
export function InspectorPanel({ sheet, label, meta, children }: Props) {
  const panel = React.useRef<HTMLElement>(null);
  const contentId = React.useId();
  const [available, setAvailable] = React.useState(0);
  const [detent, setDetent] = React.useState<Detent>("half");
  // The sheet's height while a finger is moving it.
  const [dragHeight, setDragHeight] = React.useState<number | null>(null);
  // Off until the first gesture, so the sheet doesn't grow into place on load.
  const [animated, setAnimated] = React.useState(false);
  const gesture = React.useRef<{ pointer: number; y: number; height: number; moved: boolean } | null>(null);
  const swallowClick = React.useRef(false);

  React.useLayoutEffect(() => {
    const area = panel.current?.parentElement;
    if (!sheet || !area) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.height));
    observer.observe(area);
    return () => observer.disconnect();
  }, [sheet]);

  const heights = sheetHeights(available);
  const height = dragHeight ?? heights[detent];
  const open = detent !== "peek" || dragHeight !== null;

  function rest(next: Detent) {
    setAnimated(true);
    setDetent(next);
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    // A drag that ended without a click must not swallow this gesture's.
    swallowClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, y: event.clientY, height: heights[detent], moved: false };
  }

  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const travel = drag.y - event.clientY;
    if (!drag.moved && Math.abs(travel) < DRAG_SLOP) return;
    drag.moved = true;
    setDragHeight(Math.max(heights.peek, Math.min(heights.full, drag.height + travel)));
  }

  function onPointerEnd(event: React.PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    gesture.current = null;
    if (!drag.moved) return;
    // The click that follows a drag must not also toggle the sheet.
    swallowClick.current = true;
    const travel = event.type === "pointercancel" ? 0 : drag.y - event.clientY;
    setDragHeight(null);
    rest(settleSheet(drag.height + travel, travel, heights, detent));
  }

  function onClick() {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    rest(detent === "peek" ? "half" : "peek");
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    rest(stepSheet(detent, event.key === "ArrowUp" ? 1 : -1));
  }

  return (
    <>
      {/* Keeps the canvas and the screens above the resting sheet. Pulled all
          the way up, the sheet covers them instead of squeezing them further. */}
      <div aria-hidden className={sheet ? "shrink-0" : "hidden"} style={sheet ? { height: heights[detent === "full" ? "half" : detent] } : undefined} />
      <aside
        ref={panel}
        aria-label={label}
        data-sheet={sheet ? detent : undefined}
        className={cn(
          "w-full bg-card",
          sheet
            ? "absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-xl border-t shadow-[0_-10px_30px_-18px_rgb(0_0_0/0.45)]"
            : "max-h-96 shrink-0 overflow-hidden border-l lg:max-h-none lg:w-80",
          sheet && animated && dragHeight === null && "transition-[height] duration-200 ease-out motion-reduce:transition-none",
        )}
        style={sheet ? { height } : undefined}
      >
        {sheet && (
          <button
            key="handle"
            type="button"
            className="relative flex h-11 w-full shrink-0 cursor-grab touch-none items-end justify-between gap-2 px-3 pb-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
            aria-expanded={detent !== "peek"}
            aria-controls={contentId}
            aria-label={`${label}: ${detent === "peek" ? "show" : "hide"} (drag or use the arrow keys to resize)`}
            title={detent === "peek" ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onClick={onClick}
            onKeyDown={onKeyDown}
          >
            <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-muted-foreground/40" />
            <span className="text-sm font-semibold leading-none">{label}</span>
            <span className="flex items-center gap-1.5 text-xs uppercase leading-none tracking-wide text-muted-foreground">
              {meta}
              {detent === "peek" ? <ChevronUp aria-hidden className="h-4 w-4" /> : <ChevronDown aria-hidden className="h-4 w-4" />}
            </span>
          </button>
        )}
        {/* Put away, the controls are off screen: keep focus and the
            accessibility tree out of them as well. */}
        <div key="content" id={contentId} inert={sheet && !open} className={sheet ? "min-h-0 flex-1" : "h-full min-h-0"}>
          {children}
        </div>
      </aside>
    </>
  );
}
