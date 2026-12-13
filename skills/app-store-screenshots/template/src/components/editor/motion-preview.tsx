"use client";
import * as React from "react";
import { Download, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { drawMotion, encodeMotion, FPS, SECONDS, type Motion } from "@/lib/creative-motion";
import { downloadBlob } from "@/lib/utils";

export type MotionPreviewProps = {
  art: HTMLCanvasElement;
  name: string;
  width: number;
  height: number;
  screen: number;
  locale: string;
};

export function MotionPreview({ art, name, width, height, screen, locale, onClose }: MotionPreviewProps & { onClose: () => void }) {
  const [preview, setPreview] = React.useState<HTMLCanvasElement | null>(null);
  const time = React.useRef(0);
  const job = React.useRef<AbortController | null>(null);
  const [motion, setMotion] = React.useState<Motion>("Breathe");
  const [playing, setPlaying] = React.useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [error, setError] = React.useState("");
  const busy = progress !== null;

  React.useEffect(() => () => job.current?.abort(), []);
  React.useEffect(() => {
    const ctx = preview?.getContext("2d");
    if (!ctx) return;
    let last = performance.now();
    let frame = 0;
    function tick(now: number) {
      if (playing) time.current += now - last;
      last = now;
      drawMotion(ctx!, art, motion, (time.current / (SECONDS * 1000)) % 1);
      if (playing) frame = requestAnimationFrame(tick);
    }
    tick(last);
    return () => cancelAnimationFrame(frame);
  }, [preview, art, playing, motion]);

  async function download() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setProgress(0);
    setError("");
    try {
      const blob = await encodeMotion(art, motion, width, height, controller.signal, setProgress);
      if (!controller.signal.aborted) downloadBlob(blob, `${name}-${motion.toLowerCase()}.mp4`);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Video export failed.");
    } finally {
      job.current = null;
      setProgress(null);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[95dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Motion preview</DialogTitle>
          <DialogDescription>
            Screen {screen} · {locale.toUpperCase()} · {width} × {height} · {SECONDS} seconds · {FPS} fps · Silent loop
          </DialogDescription>
        </DialogHeader>
        <canvas ref={setPreview} width={960} height={Math.round(960 * height / width)}
          className="w-full rounded-md ring-1 ring-black/10" aria-label="Animated creative preview" />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="icon" variant="outline" aria-label={playing ? "Pause preview" : "Play preview"} onClick={() => setPlaying(!playing)}>
            {playing ? <Pause /> : <Play />}
          </Button>
          {(["Breathe", "Drift"] as const).map(effect => (
            <Button key={effect} variant={motion === effect ? "secondary" : "ghost"} size="sm"
              disabled={busy} aria-pressed={motion === effect} onClick={() => setMotion(effect)}>{effect}</Button>
          ))}
          {busy ? (
            <Button className="ml-auto" variant="outline" onClick={() => job.current?.abort()}>Cancel · {progress}%</Button>
          ) : (
            <Button className="ml-auto" onClick={download}><Download /> Download MP4</Button>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
