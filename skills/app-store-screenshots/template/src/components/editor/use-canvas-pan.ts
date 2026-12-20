import * as React from "react";

/** Move the viewport without handing the gesture to a layer underneath. */
export function useCanvasPan(ref: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let space = false;
    let drag: { id: number; x: number; y: number } | null = null;

    const cursor = () => {
      if (drag || space) el.dataset.pan = drag ? "grabbing" : "grab";
      else delete el.dataset.pan;
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Keep native activation, editing and keyboard sorting in focused controls.
      if (event.target !== document.body && event.target !== el) return;
      event.preventDefault();
      if (event.repeat) return;
      space = true;
      cursor();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      space = false;
      cursor();
    };
    const start = (event: PointerEvent) => {
      if (drag || event.pointerType !== "mouse") return;
      if (event.button !== 1 && !(space && event.button === 0)) return;
      // Suppress the compatibility mousedown that would start a layer drag.
      event.preventDefault();
      event.stopPropagation();
      el.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: el.scrollLeft + event.clientX, y: el.scrollTop + event.clientY };
      cursor();
    };
    const move = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      el.scrollTo({ left: drag.x - event.clientX, top: drag.y - event.clientY, behavior: "instant" });
    };
    const end = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      cursor();
    };
    const reset = () => {
      if (drag && el.hasPointerCapture(drag.id)) el.releasePointerCapture(drag.id);
      drag = null;
      space = false;
      cursor();
    };

    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener("keydown", keyDown, { signal });
    window.addEventListener("keyup", keyUp, { signal });
    window.addEventListener("blur", reset, { signal });
    el.addEventListener("pointerdown", start, { capture: true, signal });
    el.addEventListener("pointermove", move, { signal });
    el.addEventListener("pointerup", end, { signal });
    el.addEventListener("pointercancel", end, { signal });
    el.addEventListener("lostpointercapture", end, { signal });
    return () => {
      controller.abort();
      reset();
    };
  }, [ref]);
}
