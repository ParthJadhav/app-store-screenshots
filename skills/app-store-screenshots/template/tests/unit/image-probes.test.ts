import { describe, expect, it } from "vitest";
import { imageProbes } from "@/lib/export-render";

const prefix = "data:image/svg+xml;charset=utf-8,";
const asSvg = (body: string) => prefix + encodeURIComponent(`<svg>${body}</svg>`);
const blank = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

describe("imageProbes", () => {
  it("blanks captures and keeps each bezel only for the bezel pass", () => {
    const body = (shot: string, frame: string) =>
      `<img src="${shot}" alt="漢字 🐾 %22"/><img data-export-check="full" src="${frame}"/>` +
      `<img src="${frame}" data-export-check="full"/><img src="${shot}"/>`;
    const probes = imageProbes(asSvg(body("data:image/png;base64,abc/++=", "frame")));
    expect(probes.blank).toBe(asSvg(body(blank, blank)));
    expect(probes.bezels).toBe(asSvg(body(blank, "frame")));
    for (const mode of ["images", "frames"] as const) {
      const selector = mode === "frames" ? "[data-export-frame]" : 'img:not([data-export-check="full"])';
      const style = `<style>${selector}{background:linear-gradient(red,cyan)!important}</style>`;
      expect(probes.highlight(mode)).toBe(asSvg(body(blank, blank) + style));
    }
  });

  it("leaves escaped text, unrelated attributes and images without sources intact", () => {
    const svg = asSvg('&lt;img src="text"/&gt;<img data-src="a"/><img/><div src="b"></div>');
    expect(imageProbes(svg).blank).toBe(svg);
  });

  it("rejects a broken verification source", () => {
    expect(() => imageProbes("not an SVG")).toThrow(/verify/);
    expect(() => imageProbes(asSvg('<img src="unfinished/>'))).toThrow(/verify/);
  });
});
