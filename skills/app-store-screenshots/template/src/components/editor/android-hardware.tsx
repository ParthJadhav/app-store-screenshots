import * as React from "react";

// The body of the built-in Android frames, drawn as SVG so it stays sharp at
// every export size: a metal rim, black glass, buttons, antenna lines and a
// camera. It is modelled on no maker's device, so it needs no licence.

type Side = "left" | "right" | "top" | "bottom";
type Box = { x: number; y: number; w: number; h: number };

type Hardware = {
  /** The frame's size; its aspect is the device's FRAME_ASPECT. */
  w: number;
  h: number;
  /** Where the capture goes. */
  screen: Box;
  /** The metal body. Its buttons stand out, up to the frame's edge. */
  body: Box;
  /** Corner radius of the screen. */
  round: number;
  /** Side, distance from its start, length. */
  buttons: [Side, number, number][];
  /** Antenna lines, as distances from both ends of these sides. */
  antennas: { sides: Side[]; at: number };
  /** Camera centre and diameter. */
  camera: { x: number; y: number; size: number };
  /** Width of the earpiece slit above the screen. */
  earpiece?: number;
};

export const ANDROID_HARDWARE = {
  // The camera stays within Android's 24 dp status bar, clear of the app itself.
  phone: {
    w: 900, h: 1950,
    screen: { x: 31.5, y: 39, w: 837, h: 1872 },
    body: { x: 5, y: 12.5, w: 890, h: 1925 },
    round: 66,
    buttons: [["right", 372, 196], ["right", 638, 114]],
    antennas: { sides: ["left", "right"], at: 196 },
    camera: { x: 450, y: 65, size: 34 },
    earpiece: 126,
  },
  // Tablets are held sideways, so their camera is in the long edge.
  tabletPortrait: {
    w: 1000, h: 1600,
    screen: { x: 35, y: 35.2, w: 930, h: 1529.6 },
    body: { x: 5, y: 5.2, w: 990, h: 1589.6 },
    round: 24,
    buttons: [["right", 150, 68], ["right", 262, 120]],
    antennas: { sides: ["left", "right"], at: 200 },
    camera: { x: 981.5, y: 800, size: 13 },
  },
  tabletLandscape: {
    w: 1600, h: 1000,
    screen: { x: 35.2, y: 35, w: 1529.6, h: 930 },
    body: { x: 5.2, y: 5, w: 1589.6, h: 990 },
    round: 24,
    buttons: [["top", 150, 68], ["top", 262, 120]],
    antennas: { sides: ["top", "bottom"], at: 200 },
    camera: { x: 800, y: 18.5, size: 13 },
  },
} satisfies Record<string, Hardware>;

export type AndroidHardwareKind = keyof typeof ANDROID_HARDWARE;

const RIM = 11;
const BUTTON = 10;

const n = (value: number) => +value.toFixed(2);

/** A rectangle whose corners ease in, like a real device's, instead of starting abruptly like a circle's. */
function smoothRect({ x, y, w, h }: Box, r: number): string {
  const corner = (turn: number) => (a: number, b: number) => {
    const [px, py] = [
      [x + w - a * r, y + b * r],
      [x + w - b * r, y + h - a * r],
      [x + a * r, y + h - b * r],
      [x + b * r, y + a * r],
    ][turn];
    return `${n(px)} ${n(py)}`;
  };
  const path = [0, 1, 2, 3].map((turn) => {
    const p = corner(turn);
    return `${turn ? "L" : "M"}${p(1.52866, 0)}C${p(1.08849, 0)} ${p(0.86841, 0)} ${p(0.63149, 0.07491)}`
      + `C${p(0.37282, 0.16906)} ${p(0.16906, 0.37282)} ${p(0.07491, 0.63149)}`
      + `C${p(0, 0.86841)} ${p(0, 1.08849)} ${p(0, 1.52866)}`;
  });
  return `${path.join("")}Z`;
}

const inset = ({ x, y, w, h }: Box, by: number): Box => ({ x: x + by, y: y + by, w: w - 2 * by, h: h - 2 * by });

/** A box on one side of `body`: `from` to `to` across the edge (negative is outside), `along` it for `length`. */
function onEdge(body: Box, side: Side, from: number, to: number, along: number, length: number): Box {
  const across = to - from;
  switch (side) {
    case "left": return { x: body.x + from, y: body.y + along, w: across, h: length };
    case "right": return { x: body.x + body.w - to, y: body.y + along, w: across, h: length };
    case "top": return { x: body.x + along, y: body.y + from, w: length, h: across };
    case "bottom": return { x: body.x + along, y: body.y + body.h - to, w: length, h: across };
  }
}

const rect = ({ x, y, w, h }: Box) => ({ x: n(x), y: n(y), width: n(w), height: n(h) });

// Light from the top left that shows again at the bottom right, as on polished metal.
const BRIGHT = [[0, "#F2F1EE"], [0.12, "#C9C8C5"], [0.3, "#8E8D8B"], [0.5, "#B9B8B5"], [0.68, "#7C7B7A"], [0.88, "#BDBCB9"], [1, "#EDECE9"]] as const;
const MIDDLE = [[0, "#B5B4B1"], [0.2, "#777674"], [0.45, "#94938F"], [0.7, "#5D5C5B"], [1, "#A3A29F"]] as const;
const DEEP = [[0, "#6E6D6B"], [0.3, "#454443"], [0.6, "#5A5958"], [1, "#4B4A49"]] as const;
const GLASS = [[0, "#3A3A3D"], [0.18, "#17171A"], [0.5, "#0C0C0E"], [0.82, "#151517"], [1, "#2C2C2F"]] as const;
const LENS = [[0, "#2A3B66"], [0.32, "#141C38"], [0.58, "#07080F"], [0.62, "#1D1E24"], [0.7, "#08080A"], [1, "#000000"]] as const;

const stops = (colors: readonly (readonly [number, string])[]) =>
  colors.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />);

/** Everything around the screen, drawn over it so the capture's corners tuck under the glass. */
export function AndroidHardware({ kind }: { kind: AndroidHardwareKind }) {
  // Several devices share a page, and SVG ids are global to it.
  const id = React.useId().replace(/[^\w-]/g, "");
  const { w, h, screen, body, round, buttons, antennas, camera, earpiece }: Hardware = ANDROID_HARDWARE[kind];
  const edge = screen.x - body.x;
  // Rings with the screen cut out, each a little further in than the one before.
  // Only the last one, black, ends at the screen: the metal under it would shine through its smoothed edge.
  const ring = (by: number, fill: string, last = false) => {
    const hole = last ? smoothRect(screen, round) : smoothRect(inset(screen, -4), round + 4);
    return <path d={`${smoothRect(inset(body, by), round + (edge - by) * 0.92)}${hole}`} fillRule="evenodd" fill={fill} />;
  };
  const url = (name: string) => `url(#${id}-${name})`;
  const antennaLines = antennas.sides.flatMap((side) => {
    const length = side === "left" || side === "right" ? body.h : body.w;
    return [antennas.at, length - antennas.at - 10].map((along) => ({ key: `${side}-${along}`, box: onEdge(body, side, 0, RIM, along, 10) }));
  });
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${w} ${h}`}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <defs>
        <linearGradient id={`${id}-bright`} x1="0" y1="0" x2="1" y2="1">{stops(BRIGHT)}</linearGradient>
        <linearGradient id={`${id}-middle`} x1="0" y1="0" x2="1" y2="1">{stops(MIDDLE)}</linearGradient>
        <linearGradient id={`${id}-deep`} x1="0" y1="0" x2="1" y2="1">{stops(DEEP)}</linearGradient>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="1">{stops(GLASS)}</linearGradient>
        <radialGradient id={`${id}-lens`}>{stops(LENS)}</radialGradient>
      </defs>
      {buttons.map(([side, along, length]) => (
        <React.Fragment key={along}>
          <rect {...rect(onEdge(body, side, -BUTTON / 2, BUTTON / 2, along, length))} rx={3.2} fill="#242322" />
          <rect {...rect(onEdge(body, side, -BUTTON / 2 + 1, BUTTON / 2, along + 1.4, length - 2.8))} rx={2.4} fill={url("middle")} />
        </React.Fragment>
      ))}
      {ring(0, "#2A2928")}
      {ring(1, url("bright"))}
      {ring(3, url("middle"))}
      {ring(RIM - 3.8, url("deep"))}
      {ring(RIM - 2.2, url("bright"))}
      {antennaLines.map(({ key, box }) => <rect key={key} {...rect(box)} fill="#3B3A39" opacity={0.62} />)}
      {ring(RIM - 0.9, "#000000")}
      {ring(RIM + 0.2, url("glass"))}
      {ring(RIM + 3.2, "#060607", true)}
      {earpiece ? (
        <>
          <rect x={n((w - earpiece) / 2)} y={n(body.y + RIM + 1.8)} width={earpiece} height={4.8} rx={2.4} fill="#000000" />
          <rect x={n((w - earpiece) / 2)} y={n(body.y + RIM + 5.2)} width={earpiece} height={1.4} rx={0.7} fill="#4A4A4D" />
        </>
      ) : null}
      <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.size / 20})`}>
        <circle r={10} fill="#000000" />
        <circle r={8.6} fill={url("lens")} />
        <path d="M-3.9-1.6A4.2 4.2 0 0 1 .6-4.2" fill="none" stroke="#9DB4F0" strokeWidth={1.1} strokeLinecap="round" opacity={0.75} />
        <circle cx={2} cy={2.3} r={1} fill="#7B5BD6" opacity={0.55} />
      </g>
    </svg>
  );
}
