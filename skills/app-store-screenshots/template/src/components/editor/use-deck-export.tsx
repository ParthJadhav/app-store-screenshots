"use client";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { screenshotFontFamily, themeById } from "@/lib/constants";
import { DEVICES, canvasSize } from "@/lib/devices";
import { deckAssetPaths, screenshotIssues } from "@/lib/export-assets";
import { bundleName, exportCount, exportFolder, exportPlan, screenFileName, type DeckExport, type ExportScope } from "@/lib/export-plan";
import { didFail, preloadImages } from "@/lib/image-cache";
import type { ProjectState } from "@/lib/types";
import { downloadBlob } from "@/lib/utils";
import { DeckCanvas } from "./slide-canvas";

// What the hidden export canvas is showing right now.
type Job = { project: ProjectState; locale: string; slideIndex: number };

type Progress = { label: string; current?: number; total?: number };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Exports screens as PNGs, one per screen × locale × store size: the open
 * deck, one screen of it, or every deck in use. More than one file comes as
 * a zip.
 *
 * Render `layer` once anywhere in the editor. It is the off-screen,
 * full-resolution copy of the deck that gets rasterised, and it only exists
 * while an export runs, so normal editing never pays to keep it in sync.
 */
export function useDeckExport() {
  const [progress, setProgress] = React.useState<Progress | null>(null);
  const [job, setJob] = React.useState<Job | null>(null);
  const inProgress = React.useRef<AbortController | null>(null);
  const target = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => () => inProgress.current?.abort(), []);

  const cancel = () => {
    inProgress.current?.abort();
    toast("Export cancelled");
  };

  const exportDeck = React.useCallback(async (state: ProjectState, scope: ExportScope = { kind: "deck" }) => {
    if (inProgress.current) return;
    const plan = exportPlan(state, scope);
    if (!plan.length) {
      const empty = scope.kind === "all" || !(state.slidesByDevice[state.device] || []).length;
      toast.error(empty ? "No screens to export" : "Nothing to export");
      return;
    }

    const controller = new AbortController();
    inProgress.current = controller;
    setProgress({ label: "Preparing export…" });
    setJob({ project: plan[0].project, locale: state.locale, slideIndex: plan[0].indexes[0] });
    try {
      await bundle(state, scope, plan, controller.signal, {
        setProgress,
        show: (project, locale, slideIndex) => setJob({ project, locale, slideIndex }),
        target,
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      toast.error("Export failed", {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setJob(null);
      setProgress(null);
      inProgress.current = null;
    }
  }, []);

  return {
    status: progress ? <ExportStatus progress={progress} cancel={cancel} /> : null,
    /** Set from the moment an export starts, before React re-renders. */
    inProgress,
    exportDeck,
    layer: job ? <ExportLayer job={job} target={target} /> : null,
  };
}

function ExportStatus({ progress, cancel }: { progress: Progress; cancel: () => void }) {
  const { label, current, total } = progress;
  return (
    <div className="shrink-0 border-b bg-muted/50 px-3 py-2">
      <div className="mx-auto flex max-w-xl items-center gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div role="status" className="flex items-center justify-between gap-2 text-xs font-medium">
            <span className="min-w-0 text-balance">{label}</span>
            {current && <span className="shrink-0 tabular-nums text-muted-foreground">{current} / {total}</span>}
          </div>
          <div aria-hidden className="h-1 overflow-hidden rounded-full bg-border">
            <div
              className={current ? "h-full rounded-full bg-primary motion-safe:transition-[width]" : "h-full bg-primary/50 motion-safe:animate-pulse"}
              style={{ width: current && total ? `${(current / total) * 100}%` : undefined }}
            />
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={cancel} aria-label="Cancel export">Cancel</Button>
      </div>
    </div>
  );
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
            exportIndex={job.slideIndex}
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
  scope: ExportScope,
  plan: DeckExport[],
  signal: AbortSignal,
  ui: {
    setProgress: (progress: Progress) => void;
    show: (project: ProjectState, locale: string, slideIndex: number) => void;
    target: React.RefObject<HTMLDivElement | null>;
  },
) {
  const locales = state.locales;
  // Let the editor unlock even when a shared asset load or a browser API
  // stalls. Late results belong to this run and must never trigger a download.
  function wait<T>(work: Promise<T>): Promise<T> {
    signal.throwIfAborted();
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  }

  // The rasteriser and zip writer are only needed here, so they stay out of
  // the editor's initial bundle.
  const [{ default: JSZip }, { renderSlide, waitForPaint }] = await wait(Promise.all([
    import("jszip"),
    import("@/lib/export-render"),
  ]));

  const exportPaths = [...new Set(plan.flatMap((deck) => deckAssetPaths(deck.project, deck.project.device, deck.indexes)))];
  await wait(preloadImages(exportPaths, { retryFailed: true }));
  const missingPaths = exportPaths.filter(didFail);
  if (missingPaths.length) {
    throw new Error(`Images could not be loaded: ${missingPaths.slice(0, 3).join(", ")}`);
  }
  await wait(waitForPaint());

  warnAboutScreenshots(plan);
  await wait(fontsReady(state));

  const zip = new JSZip();
  const written: { path: string; data: Uint8Array }[] = [];
  const totalUnits = exportCount(plan, locales.length);
  const totalRenders = plan.reduce((total, deck) => total + deck.indexes.length, 0) * locales.length;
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
  for (const { project, indexes, sizes } of plan) {
    const slides = project.slidesByDevice[project.device] || [];
    const { cW, cH } = canvasSize(project.device, project.orientation);
    // Several decks: say which one a count or a failure belongs to.
    const deck = plan.length > 1 ? `${DEVICES[project.device].label} ` : "";
    for (const locale of locales) {
      // Let the new deck's or locale's copy and captures lay out before the first capture.
      ui.show(project, locale, indexes[0]);
      await wait(waitForPaint());

      for (const i of indexes) {
        const slide = slides[i];
        render += 1;
        ui.setProgress({
          label: `${DEVICES[project.device].label} · ${locale.toUpperCase()} · Screen ${i + 1}`,
          current: render,
          total: totalRenders,
        });
        ui.show(project, locale, i);
        await wait(waitForPaint());
        const el = ui.target.current;
        const label = `${deck}${locale} screen ${i + 1}`;
        if (!el) {
          await wait(encoding);
          failed += sizes.length;
          errors.push(`${label}: render target missing`);
          continue;
        }
        const filename = screenFileName(i, slide.layout);
        const fail = (e: unknown) => {
          if (signal.aborted) return;
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`${label}: ${msg}`);
          console.error("Export failed", { device: project.device, slideId: slide.id, locale }, e);
        };
        let pngs: Promise<Uint8Array[]>;
        try {
          const rendered = await wait(capture(el, () => renderSlide(el, cW, cH, undefined, signal)));
          if (rendered.missingImages > 0) incomplete.push(label);
          pngs = Promise.all(sizes.map((size) => rendered.toPng(size.w, size.h)));
        } catch (e) {
          signal.throwIfAborted();
          fail(e);
          await wait(encoding);
          failed += sizes.length;
          continue;
        }
        // Attach rejection handling now: this screen can fail while the
        // previous screen is still encoding.
        const nextEncoding = pngs.then(
          (files) => {
            if (signal.aborted) return;
            sizes.forEach((size, index) => {
              const path = `${exportFolder(project, size, locale)}/${filename}`;
              zip.file(path, files[index]);
              written.push({ path, data: files[index] });
            });
            okCount += sizes.length;
          },
          (e) => {
            fail(e);
            failed += sizes.length;
          },
        );
        await wait(encoding);
        encoding = nextEncoding;
      }
    }
  }
  await wait(encoding);

  if (okCount > 0) {
    const name = bundleName(state, scope, plan, stamp());
    try {
      // One screen at one size in one language is a picture, not a bundle.
      if (scope.kind === "screen" && written.length === 1) {
        downloadBlob(new Blob([written[0].data as BlobPart], { type: "image/png" }), `${name}.png`);
      } else {
        ui.setProgress({ label: "Bundling PNGs…" });
        // Stop reading further chunks if cancelled, even if the stream
        // only starts after the user has already returned to the editor.
        const stream = zip.generateInternalStream({ type: "blob" });
        const blob = await wait(stream.accumulate(() => {
          if (signal.aborted) stream.pause();
        }));
        downloadBlob(blob, `${name}.zip`);
      }
    } catch (e) {
      signal.throwIfAborted();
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

  const what = scope.kind === "screen" ? ` of screen ${plan[0].indexes[0] + 1}` : "";
  const summary =
    plan.length > 1
      ? `${plural(plan.length, "device")} × ${plural(locales.length, "locale")}`
      : `${plural(locales.length, "locale")} × ${plural(plan[0].sizes.length, "size")}`;
  if (failed === 0) {
    toast.success(`Exported ${plural(okCount, "PNG")}${what} (${summary})`);
  } else if (okCount === 0) {
    toast.error(`All ${failed} renders failed`, { description: errors.slice(0, 3).join("\n") });
  } else {
    toast.error(`${failed} of ${totalUnits} renders failed`, { description: errors.slice(0, 3).join("\n") });
  }
}

function warnAboutScreenshots(plan: DeckExport[]) {
  let missing = 0;
  let reusedBack = 0;
  let mismatched = 0;
  for (const deck of plan) {
    const issues = screenshotIssues(deck.project, deck.indexes);
    missing += issues.missing;
    reusedBack += issues.reusedBack;
    mismatched += issues.mismatched;
  }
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
