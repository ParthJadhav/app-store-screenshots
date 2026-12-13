import * as React from "react";

/**
 * Shrinks a full-size canvas for a static preview (thumbnails, Style Lab, crops).
 *
 * Uses CSS `zoom`, not `transform: scale()`. Under `scale()` Chrome paints each
 * 3D-tilted device (Scene → Tilt) at full canvas size; a few dozen of those
 * exceed its GPU tile budget, and layers drop out and flicker on hover/scroll.
 * Under `zoom` layout runs at the small size, so the layers are painted small.
 *
 * Lengths in `style` (left, top, width, height) are full-size canvas px.
 */
export function Zoomed({ zoom, style, children }: { zoom: number; style?: React.CSSProperties; children: React.ReactNode }) {
  return <div style={{ position: "absolute", left: 0, top: 0, ...style, zoom }}>{children}</div>;
}
