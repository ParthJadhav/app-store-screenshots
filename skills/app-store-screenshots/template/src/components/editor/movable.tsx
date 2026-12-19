"use client";
import * as React from "react";
import { Rnd } from "react-rnd";
import { RotateCw, Trash2 } from "lucide-react";
import type { Rect } from "@/lib/layouts";
import { clampRect, dragAxis, type DragAxis, movedEnough, normalizeRotation, snapRotation, snapToGuides, type Box } from "@/lib/placement";
import type { ElementTransform } from "@/lib/types";
import { useCoarsePointer } from "@/lib/use-media-query";
import { TEXT_DRAG_CANCEL_SELECTOR } from "./editable-text";

type Props = {
  rect: Rect;
  boundsW: number;
  boundsH: number;
  /** Width of one screen, for alignment guides. Bounds are a row of these on a connected canvas. */
  screenW: number;
  editable?: boolean;
  textLayer?: boolean;
  previewScale: number;
  onChange: (t: ElementTransform) => void;
  children: React.ReactNode;
  lockAspectRatio?: number | boolean;
  zIndex?: number;
  rotation?: number;
  allowOverflow?: boolean;
  selected?: boolean;
  onRemove?: () => void;
  onSelect?: () => void;
};

type Guides = { x: number | null; y: number | null; screenX: number; translate: string };

// Isolated screens have separate parents. Connected screens share one and
// already use strip coordinates. Read exact selection boxes once per drag,
// without forcing layout or converting rounded CSS pixels back to canvas units.
function siblingBoxes(node: HTMLElement): Box[] {
  const peers: Box[] = [];
  for (const other of node.parentElement?.querySelectorAll<HTMLElement>(":scope > [data-snap-box]") ?? []) {
    if (other === node) continue;
    const [x, y, width, height] = other.dataset.snapBox!.split(",").map(Number);
    peers.push({ x, y, width, height });
  }
  return peers;
}

// On-screen size of the controls, whatever the canvas zoom. Fingers need more.
const HANDLE_PX = 14;
const HANDLE_PX_COARSE = 28;
const BUTTON_PX = 28;
const BUTTON_PX_COARSE = 36;
// Snap distance in on-screen pixels, independent of zoom.
const SNAP_PX = 6;
const GUIDE_COLOR = "rgba(236, 72, 153, 0.95)";

/**
 * A canvas element that can be dragged, resized, rotated and removed. Static
 * (export, thumbnails) unless `editable`.
 *
 * On touch devices an element must be selected (tapped) before it drags, so a
 * swipe across the canvas scrolls the deck instead of moving whatever is under
 * the finger.
 */
export function Movable({
  rect,
  boundsW,
  boundsH,
  screenW,
  editable,
  textLayer,
  previewScale,
  onChange,
  children,
  lockAspectRatio,
  zIndex,
  rotation = 0,
  allowOverflow = false,
  selected = false,
  onRemove,
  onSelect,
}: Props) {
  const coarse = useCoarsePointer();
  const [guides, setGuides] = React.useState<Guides | null>(null);
  const dragged = React.useRef(false);
  const peers = React.useRef<Box[]>([]);
  const [axis, setAxis] = React.useState<DragAxis>("both");
  const [resizeShift, setResizeShift] = React.useState<boolean | null>(null);
  const resizing = resizeShift !== null;
  // react-rnd measures the initial ratio on pointer down, then reads the lock
  // on each move. Only the active resize needs keyboard listeners.
  React.useEffect(() => {
    if (!resizing) return;
    const sync = (event: KeyboardEvent) => {
      if (event.key === "Shift") setResizeShift(event.shiftKey);
    };
    const release = () => setResizeShift(false);
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("blur", release);
    };
  }, [resizing]);
  const turn = React.useRef<{ pointer: number; x: number; y: number; angle: number } | null>(null);
  const [previewRotation, setPreviewRotation] = React.useState<number | null>(null);
  const shownRotation = previewRotation ?? rotation;

  // The editor shows the clamped rect, so export and thumbnails must place the
  // element there too — an out-of-bounds saved rect would otherwise export
  // somewhere the user never saw it.
  const display = clampRect(rect, boundsW, boundsH, allowOverflow);

  function startRotate(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || turn.current) return;
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.closest(".rnd-editable")?.getBoundingClientRect();
    if (!box) return;
    onSelect?.();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    e.currentTarget.setPointerCapture(e.pointerId);
    turn.current = { pointer: e.pointerId, x, y, angle: pointerAngle(e.clientX, e.clientY, x, y) };
  }

  // Preview locally. Even a slow turn is one edit, and cancellation saves nothing.
  function previewTurn(e: React.PointerEvent<HTMLButtonElement>) {
    const start = turn.current;
    if (!start || e.pointerId !== start.pointer) return;
    const angle = rotation + pointerAngle(e.clientX, e.clientY, start.x, start.y) - start.angle;
    setPreviewRotation(e.shiftKey ? snapRotation(angle) : normalizeRotation(angle));
  }

  function endTurn(e: React.PointerEvent<HTMLButtonElement>) {
    if (turn.current?.pointer !== e.pointerId) return;
    turn.current = null;
    setPreviewRotation(null);
    if (e.type === "pointerup" && shownRotation !== rotation) {
      onChange({ ...display, rotation: shownRotation, zIndex });
    }
  }

  // Rotation lives on the inner wrapper so the Rnd's axis-aligned rect remains
  // the authoritative bounding box for drag/resize math. A bare mousedown
  // listener (no stopPropagation — that would prevent react-rnd from starting
  // a drag) marks the element as the current selection.
  const rotated = (
    <div
      onMouseDown={(event) => {
        if (editable) onSelect?.();
        // Only the primary button drags: the Rnd below accepts any press so
        // that Alt can be held, and this keeps a right-click from starting one.
        if (event.button !== 0) event.stopPropagation();
      }}
      style={{
        width: "100%",
        height: "100%",
        transform: shownRotation ? `rotate(${shownRotation}deg)` : undefined,
        transformOrigin: "center center",
      }}
    >
      {children}
    </div>
  );

  if (!editable) {
    return (
      <div
        style={{
          position: "absolute",
          left: display.x,
          top: display.y,
          width: display.width,
          height: display.height,
          zIndex,
        }}
      >
        {rotated}
      </div>
    );
  }

  const controlScale = Math.max(0.05, previewScale);
  const handle = (coarse ? HANDLE_PX_COARSE : HANDLE_PX) / controlScale;
  const button = (coarse ? BUTTON_PX_COARSE : BUTTON_PX) / controlScale;
  const icon = button / 2;
  // Alt suppresses snapping independently of the movement axis.
  const snap = (box: Box, event: { altKey?: boolean }, direction: DragAxis) =>
    event.altKey ? null : snapToGuides(box, screenW, boundsW, boundsH, SNAP_PX / controlScale, direction, peers.current, allowOverflow);
  const line = 1.5 / controlScale;

  return (
    <>
      <Rnd
        // Leave controls, touch editing and text selection to the browser.
        cancel={`.rnd-delete-handle, .rnd-rotate-handle, ${TEXT_DRAG_CANCEL_SELECTOR}`}
        bounds={allowOverflow ? undefined : "parent"}
        // react-rnd ignores a press made with Alt, Shift, Ctrl or ⌘ held unless
        // told otherwise, and Alt + drag is how an element is placed freely.
        allowAnyClick
        // Rnd clears ranges a frame after mouseup, which can erase the word
        // selected by a fast double-click. Text drags clear their own range.
        enableUserSelectHack={!textLayer}
        scale={previewScale}
        dragAxis={axis}
        lockAspectRatio={lockAspectRatio || resizeShift === true}
        disableDragging={coarse && !selected}
        enableResizing={!coarse || selected}
        position={{ x: display.x, y: display.y }}
        size={{ width: display.width, height: display.height }}
        data-snap-box={[display.x, display.y, display.width, display.height].join(",")}
        onDragStart={() => {
          dragged.current = false;
          onSelect?.();
        }}
        onResizeStart={(event) => {
          if (!lockAspectRatio) setResizeShift(event.shiftKey);
          onSelect?.();
        }}
        onDrag={(e, d) => {
          // A deliberate drag may end close to its origin to engage a guide.
          if (!dragged.current) {
            if (!movedEnough(d.x - display.x, d.y - display.y, previewScale)) return;
            dragged.current = true;
            // A press places the native caret. Only blur once a drag is
            // deliberate, so clicks and small wobbles still edit in place.
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && focused.isContentEditable && d.node.contains(focused)) {
              focused.blur();
              window.getSelection()?.removeAllRanges();
            }
            peers.current = siblingBoxes(d.node);
          }
          const direction = dragAxis(axis, e.shiftKey, d.x - display.x, d.y - display.y);
          if (direction !== axis) setAxis(direction);
          const moving = { ...display, x: direction === "y" ? display.x : d.x, y: direction === "x" ? display.y : d.y };
          const snapped = snap(moving, e, direction);
          const next = snapped && (snapped.guideX !== null || snapped.guideY !== null)
            ? {
                x: snapped.guideX, y: snapped.guideY, screenX: snapped.screenX,
                // Overlay the correction on Rnd's transform so the pointer stays free to leave the guide.
                translate: `${snapped.box.x - moving.x}px ${snapped.box.y - moving.y}px`,
              }
            : null;
          setGuides(next);
        }}
        onDragStop={(e, d) => {
          setAxis("both");
          setGuides(null);
          // A click that never moved the element is a selection, not an edit.
          if (!dragged.current) return;
          const dropped = { ...display, x: axis === "y" ? display.x : d.x, y: axis === "x" ? display.y : d.y };
          const next = clampRect(snap(dropped, e, axis)?.box ?? dropped, boundsW, boundsH, allowOverflow);
          peers.current = [];
          if (next.x !== display.x || next.y !== display.y) onChange({ ...next, rotation, zIndex });
        }}
        onResizeStop={(_e, _dir, ref, delta, position) => {
          setResizeShift(null);
          if (!movedEnough(delta.width, delta.height, previewScale)) return;
          const next = clampRect(
            {
              x: position.x,
              y: position.y,
              width: parseFloat(ref.style.width),
              height: parseFloat(ref.style.height),
            },
            boundsW,
            boundsH,
            allowOverflow,
          );
          if (next.width !== display.width || next.height !== display.height) onChange({ ...next, rotation, zIndex });
        }}
        style={{ zIndex, translate: guides?.translate }}
        resizeHandleStyles={resizeHandles(handle)}
        className={selected ? "rnd-editable rnd-selected" : "rnd-editable"}
      >
        {rotated}
        {selected && onRemove && (
          <button
            type="button"
            className="rnd-delete-handle"
            style={{ left: -button / 2, top: -button / 2, width: button, height: button }}
            onClick={(event) => { event.stopPropagation(); onRemove(); }}
            title="Delete selected element (Delete)"
            aria-label="Delete selected element"
          >
            <Trash2 style={{ width: icon, height: icon }} />
          </button>
        )}
        <button
          type="button"
          className="rnd-rotate-handle"
          style={{ right: -button / 2, top: -button / 2, width: button, height: button, touchAction: "none" }}
          onPointerDown={startRotate}
          onPointerMove={previewTurn}
          onPointerUp={endTurn}
          onPointerCancel={endTurn}
          onLostPointerCapture={endTurn}
          onFocus={() => onSelect?.()}
          title="Rotate (hold Shift for 15° steps)"
          aria-label="Rotate element"
        >
          <RotateCw style={{ width: icon, height: icon }} />
        </button>
      </Rnd>
      {guides?.x != null && (
        <div
          aria-hidden
          data-snap-guide="x"
          style={{ position: "absolute", left: guides.x - line / 2, top: 0, width: line, height: boundsH, background: GUIDE_COLOR, zIndex: 1001, pointerEvents: "none" }}
        />
      )}
      {guides?.y != null && (
        <div
          aria-hidden
          data-snap-guide="y"
          style={{ position: "absolute", left: guides.screenX, top: guides.y - line / 2, width: screenW, height: line, background: GUIDE_COLOR, zIndex: 1001, pointerEvents: "none" }}
        />
      )}
    </>
  );
}

function pointerAngle(x: number, y: number, centerX: number, centerY: number) {
  return (Math.atan2(y - centerY, x - centerX) * 180) / Math.PI;
}

// Resize handles straddle the element's edge and keep a constant on-screen
// size: sized in canvas pixels they shrank with the zoom to a few pixels wide.
function resizeHandles(size: number): Record<string, React.CSSProperties> {
  const out = -size / 2;
  return {
    top: { height: size, top: out },
    right: { width: size, right: out },
    bottom: { height: size, bottom: out },
    left: { width: size, left: out },
    topRight: { width: size, height: size, top: out, right: out },
    bottomRight: { width: size, height: size, bottom: out, right: out },
    bottomLeft: { width: size, height: size, bottom: out, left: out },
    topLeft: { width: size, height: size, top: out, left: out },
  };
}
