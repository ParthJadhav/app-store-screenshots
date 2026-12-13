"use client";
import * as React from "react";
import { toast } from "sonner";
import { screenshotFontFamily, themeById } from "@/lib/constants";
import { canvasSize, getExportSizes, platformOf } from "@/lib/devices";
import { deckAssetPaths, screenshotIssues } from "@/lib/export-assets";
import { didFail, preloadImages } from "@/lib/image-cache";
import type { ProjectState } from "@/lib/types";
import { downloadBlob, slugify } from "@/lib/utils";
import { DeckCanvas } from "./slide-canvas";

// What the hidden export canvas is showing right now.
type Job = { project: ProjectState; locale: string; slideIndex: number };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Exports the open deck as a zip of PNGs: every screen × locale × store size.
 *
 * Render `layer` once anywhere in the editor. It is the off-screen,
 * full-resolution copy of the deck that gets rasterised, and it only exists
 * while an export runs, so normal editing never pays to keep it in sync.
 */
export function useDeckExport() {
  const [progress, setProgress] = React.useState<string | null>(null);
  const [job, setJob] = React.useState<Job | null>(null);
  const inProgress = React.useRef(false);
  const target = React.useRef<HTMLDivElement | null>(null);

  const exportDeck = React.useCallback(async (state: ProjectState) => {
    if (inProgress.current) return;
    const slides = state.slidesByDevice[state.device] || [];
    if (!slides.length) {
      toast.error("No screens to export");
      return;
    }
    const sizes = getExportSizes(state.device, state.orientation);
    if (!sizes.length) {
      toast.error("Nothing to export");
      return;
    }

    inProgress.current = true;
    setProgress("Preparing…");
    setJob({ project: state, locale: state.locale, slideIndex: 0 });
    try {
      await bundle(state, sizes, {
        setProgress,
        show: (locale, slideIndex) => setJob({ project: state, locale, slideIndex }),
        target,
      });
    } catch (error) {
      toast.error("Export failed", {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setJob(null);
      setProgress(null);
      inProgress.current = false;
    }
  }, []);

  return {
    /** Progress label while exporting ("3/10", "Bundling…"), otherwise null. */
    exporting: progress,
    /** True from the moment an export starts, before React re-renders. */
    inProgress,
    exportDeck,
    layer: job ? <ExportLayer job={job} target={target} /> : null,
  };
}

function ExportLayer({ job, target }: { job: Job; target: React.RefObject<HTMLDivElement | null> }) {
  const { project } = job;
  const slides = project.slidesByDevice[project.device] || [];
  const { cW, cH } = canvasSize(project.device, project.orientation);
  return (
    <div aria-hidden style={{ position: "absolute", left: -99999, top: 0, pointerEvents: "none" }}>
      <div
        ref={target}
        style={{ width: cW, height: cH, overflow: "hidden", position: "absolute", left: -99999, top: 0 }}
      >
        <div style={{ position: "absolute", left: -job.slideIndex * cW, top: 0, width: cW * slides.length, height: cH }}>
          <DeckCanvas
            slides={slides}
            device={project.device}
            orientation={project.orientation}
            theme={themeById(project.themeId)}
            locale={job.locale}
            appName={project.appName}
            appIcon={project.appIcon}
            fontFamily={screenshotFontFamily(project.fontId)}
            connectedCanvas={project.connectedCanvas}
            scene={project.scene}
            hideEmpty
          />
        </div>
      </div>
    </div>
  );
}

async function bundle(
  state: ProjectState,
  sizes: { w: number; h: number }[],
  ui: {
    setProgress: (label: string) => void;
    show: (locale: string, slideIndex: number) => void;
    target: React.RefObject<HTMLDivElement | null>;
  },
) {
  const slides = state.slidesByDevice[state.device] || [];
  const locales = state.locales;

  // The rasteriser and zip writer are only needed here, so they stay out of
  // the editor's initial bundle.
  const [{ default: JSZip }, { renderSlide, waitForPaint }] = await Promise.all([
    import("jszip"),
    import("@/lib/export-render"),
  ]);

  const exportPaths = deckAssetPaths(state, state.device);
  await preloadImages(exportPaths, { retryFailed: true });
  const missingPaths = exportPaths.filter(didFail);
  if (missingPaths.length) {
    throw new Error(`Images could not be loaded: ${missingPaths.slice(0, 3).join(", ")}`);
  }
  await waitForPaint();

  warnAboutScreenshots(state);
  await fontsReady(state);

  const { cW, cH } = canvasSize(state.device, state.orientation);
  const platform = platformOf(state.device);
  const zip = new JSZip();
  const totalUnits = sizes.length * locales.length * slides.length;
  const totalRenders = locales.length * slides.length;
  let render = 0;
  let okCount = 0;
  let failed = 0;
  const errors: string[] = [];
  const incomplete: string[] = [];

  // Render each slide once per locale at canvas resolution, then scale that
  // one render to every export size. The sizes are all scalings of the same
  // design, so re-rendering the DOM per size only added time. PNG encoding
  // runs in workers, so a screen encodes while the next one renders; waiting
  // for the previous screen first keeps at most one screen's pixels queued.
  let encoding: Promise<void> = Promise.resolve();
  for (const locale of locales) {
    // Let the new locale's copy and captures lay out before the first capture.
    ui.show(locale, 0);
    await waitForPaint();

    for (let i = 0; i < slides.length; i++) {
      const slide = slides[i];
      render += 1;
      ui.setProgress(`${render}/${totalRenders}`);
      ui.show(locale, i);
      await waitForPaint();
      const el = ui.target.current;
      if (!el) {
        await encoding;
        failed += sizes.length;
        errors.push(`${locale} screen ${i + 1}: render target missing`);
        continue;
      }
      const filename = `${String(i + 1).padStart(2, "0")}-${slide.layout}.png`;
      const label = `${locale} screen ${i + 1}`;
      const fail = (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`${label}: ${msg}`);
        console.error("Export failed", { slideId: slide.id, locale }, e);
      };
      let pngs: Promise<Uint8Array[]>;
      try {
        const rendered = await capture(el, () => renderSlide(el, cW, cH));
        if (rendered.missingImages > 0) incomplete.push(label);
        pngs = Promise.all(sizes.map((size) => rendered.toPng(size.w, size.h)));
      } catch (e) {
        fail(e);
        await encoding;
        failed += sizes.length;
        continue;
      }
      // Attach rejection handling now: this screen can fail while the
      // previous screen is still encoding.
      const nextEncoding = pngs.then(
        (files) => {
          sizes.forEach((size, index) => {
            zip.file(`${platform}/${state.device}/${size.w}x${size.h}/${locale}/${filename}`, files[index]);
          });
          okCount += sizes.length;
        },
        (e) => {
          fail(e);
          failed += sizes.length;
        },
      );
      await encoding;
      encoding = nextEncoding;
    }
  }
  await encoding;

  ui.setProgress("Bundling…");

  if (okCount > 0) {
    try {
      const blob = await zip.generateAsync({ type: "blob" });
      downloadBlob(blob, `${slugify(state.appName)}-${platform}-${state.device}-${stamp()}.zip`);
    } catch (e) {
      toast.error("Couldn't bundle export");
      console.error(e);
      return;
    }
  }

  if (incomplete.length > 0) {
    toast.warning("Some screenshots may be missing from the export", {
      description: `${incomplete.slice(0, 3).join(", ")}${incomplete.length > 3 ? "…" : ""}: a screenshot never finished rendering. Check those files, or export again.`,
      duration: 12000,
    });
  }

  const summary = `${plural(locales.length, "locale")} × ${plural(sizes.length, "size")}`;
  if (failed === 0) {
    toast.success(`Exported ${okCount} PNGs (${summary})`);
  } else if (okCount === 0) {
    toast.error(`All ${failed} renders failed`, { description: errors.slice(0, 3).join("\n") });
  } else {
    toast.error(`${failed} of ${totalUnits} renders failed`, { description: errors.slice(0, 3).join("\n") });
  }
}

function warnAboutScreenshots(state: ProjectState) {
  const { missing, reusedBack, mismatched } = screenshotIssues(state);
  if (missing === 0 && reusedBack === 0 && mismatched === 0) return;
  const details = [
    missing ? `${plural(missing, "screen")} will export with an empty device.` : null,
    reusedBack ? `${plural(reusedBack, "two-device screen")} will reuse the primary screenshot in back.` : null,
    mismatched
      ? `${plural(mismatched, "screen")} use${mismatched === 1 ? "s" : ""} a capture that doesn't match its iPhone Duo display, so it is letterboxed. Capture on that display.`
      : null,
  ].filter(Boolean);
  toast.warning(missing || reusedBack ? "Export includes placeholder screenshots" : "Check these screenshots", {
    description: details.join(" "),
    duration: 7000,
  });
}

// Make sure custom fonts are loaded before the snapshot, so typography in the
// PNG matches what's on screen.
async function fontsReady(state: ProjectState) {
  if (typeof document === "undefined" || !document.fonts?.ready) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        // fonts.ready only covers faces already requested; explicitly load an
        // imported font so a not-yet-used face can't export as the fallback.
        if (state.fontId === "self-hosted") await document.fonts.load(`64px ${screenshotFontFamily(state.fontId)}`);
        await document.fonts.ready;
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Font loading timed out")), 15000);
      }),
    ]);
  } catch {
    throw new Error("The screenshot font could not be loaded. Check the imported font file and connection, then retry.");
  } finally {
    clearTimeout(timeout);
  }
}

// html-to-image needs the node at (0,0) and untransformed. Each export size
// is a scaled draw of this one render, so aspect ratios that differ by a few
// pixels are cover-scaled rather than leaving transparent gutters.
async function capture<T>(el: HTMLElement, render: () => Promise<T>): Promise<T> {
  const prev = {
    left: el.style.left,
    top: el.style.top,
    position: el.style.position,
    transform: el.style.transform,
    transformOrigin: el.style.transformOrigin,
    zIndex: el.style.zIndex,
  };
  el.style.left = "0px";
  el.style.top = "0px";
  el.style.position = "absolute";
  el.style.transform = "none";
  el.style.transformOrigin = "top left";
  el.style.zIndex = "-1";
  try {
    return await render();
  } finally {
    el.style.left = prev.left || "-99999px";
    el.style.top = prev.top || "0px";
    el.style.position = prev.position || "absolute";
    el.style.transform = prev.transform;
    el.style.transformOrigin = prev.transformOrigin;
    el.style.zIndex = prev.zIndex;
  }
}

function stamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
