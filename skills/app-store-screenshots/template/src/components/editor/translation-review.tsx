"use client";
import * as React from "react";
import { ArrowDown, Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DEVICES } from "@/lib/devices";
import { isTextElementId, textElementKey } from "@/lib/elements";
import { directText, localeName } from "@/lib/locale";
import { translationFields, translationFor } from "@/lib/translations";
import type { Device, Slide } from "@/lib/types";

type Props = {
  device: Device;
  slides: Slide[];
  locale: string;
  locales: string[];
  onLocale: (locale: string) => void;
  onSelect: (slideId: string) => void;
  onChange: (slideId: string, key: "label" | "headline", value: string) => void;
  onOverlayChange: (slideId: string, textId: string, value: string) => void;
  onClose: () => void;
};

export function TranslationReview({ device, slides, locale, locales, onLocale, onClose, ...edit }: Props) {
  const list = React.useRef<HTMLDivElement>(null);
  const last = React.useRef<HTMLElement | null>(null);
  const languages = React.useMemo(() => locales.map((code) => ({ code, name: localeName(code) })), [locales]);
  // Count only fields with a source, without looking up every locale's fallback on each keystroke.
  const fields = slides.flatMap((slide) => translationFields(slide, device))
    .filter(({ text }) => Object.values(text).some(Boolean));
  const counts = languages.map(({ code, name }) => ({
    code, name,
    missing: fields.reduce((n, { text }) => directText(text, code) ? n : n + 1, 0),
  }));
  const missing = counts.find((item) => item.code === locale)?.missing ?? 0;

  // Keep rows in place as the user types. Jump past the last focused field,
  // even if it now has a translation, wrapping back to the start.
  function nextMissing() {
    const gaps = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-missing]") ?? []);
    const previous = last.current?.isConnected ? last.current : null;
    const next = gaps.find((el) => previous && previous.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ?? gaps[0];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "center" });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl p-0">
        <div className="space-y-1.5 px-4 pt-5 pr-10 sm:pl-6">
          <DialogTitle>Review translations</DialogTitle>
          <DialogDescription>
            {DEVICES[device].label} · Empty fields use the text shown alongside them. Edits apply as you type.
          </DialogDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b p-4 sm:px-6">
          <Select value={locale} onValueChange={onLocale}>
            <SelectTrigger aria-label="Editing language" className="w-full sm:w-56">
              <SelectValue>{localeName(locale)} ({locale})</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {counts.map(({ code, name, missing }) => (
                <SelectItem key={code} value={code}>
                  {name} ({code}) · {missing} missing
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {slides.length > 0 && (
            <>
              <span role="status" className="flex items-center gap-1 text-xs font-medium text-muted-foreground sm:ml-auto">
                {missing ? `${missing} missing` : <><Check className="size-4" /> No missing translations</>}
              </span>
              {missing > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={nextMissing} className="ml-auto sm:ml-1">
                  Next missing <ArrowDown />
                </Button>
              )}
            </>
          )}
        </div>
        <div
          key={`${device}/${locale}`}
          ref={list}
          onFocus={(e) => { if (e.target.matches("input, textarea")) last.current = e.target; }}
          className="min-h-0 divide-y overflow-y-auto overscroll-contain"
        >
          {slides.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No screens in this deck.</p>}
          {slides.map((slide, index) => (
            <ScreenCopy key={slide.id} slide={slide} number={index + 1} device={device} locale={locale} {...edit} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ScreenCopy = React.memo(function ScreenCopy({
  slide, number, device, locale, onSelect, onChange, onOverlayChange,
}: Pick<Props, "device" | "locale" | "onSelect" | "onChange" | "onOverlayChange"> & { slide: Slide; number: number }) {
  const id = React.useId();
  return (
    <section className="space-y-3 px-4 py-4 sm:px-6">
      <h3 className="text-sm font-semibold">Screen {number}</h3>
      {translationFields(slide, device).map(({ name, key, text }, index) => {
        const { source, value, missing } = translationFor(text, locale);
        const reference = source && text[source];
        const Field = key === "label" ? Input : Textarea;
        const label = `Screen ${number} ${name}`;
        function change(next: string) {
          if (isTextElementId(key)) onOverlayChange(slide.id, textElementKey(key), next);
          else onChange(slide.id, key, next);
        }
        return (
          <div key={key} className="grid items-start gap-2 sm:grid-cols-2 sm:gap-6">
            <div id={`${id}-${index}`} className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">{name}{source && ` · ${source.toUpperCase()}`}</div>
              <p dir="auto" className="whitespace-pre-wrap text-sm wrap-anywhere">{reference || "No other translation"}</p>
            </div>
            <div className="relative">
              <Field
                aria-label={label}
                aria-describedby={`${id}-${index}`}
                dir="auto"
                lang={locale}
                value={value}
                data-missing={missing || undefined}
                placeholder={missing ? `Using ${source?.toUpperCase()}` : name}
                onFocus={() => onSelect(slide.id)}
                onChange={(event) => change(event.target.value)}
                className="text-base data-missing:border-amber-600/60 data-missing:pr-10 sm:text-sm"
              />
              {missing && reference && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Use source for ${label}`}
                  title="Use this text unchanged"
                  className="absolute top-0.5 right-0.5 size-8 text-muted-foreground"
                  onClick={() => { onSelect(slide.id); change(reference); }}
                >
                  <Copy />
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
});
