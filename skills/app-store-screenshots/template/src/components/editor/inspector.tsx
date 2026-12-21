"use client";
import * as React from "react";
import type { ScreenAlignment } from "@/lib/placement";
import { Lightbulb, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DEVICES, deviceForOrientation, duoCompanion, isCreative, isDuoDevice, orientationOf } from "@/lib/devices";
import { captureFits, duoGeometry } from "@/lib/frame-assets";
import { elementRects, selectableLayouts, isFeatureGraphic as isBanner, layoutHint, layoutLabel, showsDevice } from "@/lib/layouts";
import { COPY_IDEA_SLOTS } from "@/lib/copy-ideas";
import { imgSize } from "@/lib/image-cache";
import { pickText, resolveScreenshot, writeLocalized } from "@/lib/locale";
import { slideColors } from "@/lib/contrast";
import { cn } from "@/lib/utils";
import type { Device, ElementId, Orientation, Slide, SlideLayout, Theme } from "@/lib/types";
import { BackgroundControls } from "./background-controls";
import { ScreenshotPicker } from "./screenshot-picker";
import { CalloutControls } from "./callout-controls";
import { ElementTransformControls } from "./element-controls";
import { TypographySection } from "./typography-controls";

type Props = {
  slide: Slide;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appIcon?: string;
  onAppIconChange: (src: string) => void;
  onRemoveElement: (id: ElementId) => void;
  selectedElementId: ElementId | null;
  onChange: (patch: Partial<Slide>) => void;
  /** Patch computed from the slide's latest state (safe after async work). */
  onUpdate: (update: (slide: Slide) => Partial<Slide>, editKey?: string) => void;
  onSelectElement: (id: ElementId | null) => void;
  onAlignElement: (id: ElementId, direction: ScreenAlignment) => void;
  onDuplicateElement: (id: ElementId) => void;
  /** Inside the phone sheet, whose handle already carries the title. */
  embedded?: boolean;
};

export function Inspector({
  slide,
  device,
  orientation,
  theme,
  locale,
  appIcon,
  onAppIconChange,
  onRemoveElement,
  selectedElementId,
  onChange,
  onUpdate,
  onSelectElement,
  onAlignElement,
  onDuplicateElement,
  embedded,
}: Props) {
  const isFeatureGraphic = isBanner(slide, device);
  const drawn = elementRects(slide, device, orientation);
  const layoutOptions = selectableLayouts(device).map((layout) => [layout, layoutLabel(layout, device)] as const);
  // On iPhone Duo the back device is the other display, so it needs its own capture.
  const companion = isDuoDevice(device) ? duoCompanion(device) : null;
  const localeLabel = slide.label?.[locale] ?? "";
  const localeHeadline = slide.headline?.[locale] ?? "";
  // When the active locale is empty, surface the fallback (typically en) as
  // the placeholder so the user sees what they're translating from.
  const headlineDefault = isFeatureGraphic ? "Your tagline." : "One idea\nper slide.";
  const labelPlaceholder = localeLabel ? "FEATURE 01" : pickText(slide.label, locale) || "FEATURE 01";
  const headlinePlaceholder = localeHeadline
    ? headlineDefault
    : pickText(slide.headline, locale) || headlineDefault;

  function removeButton(id: "device" | "deviceSecondary", label: string) {
    return (
      <Button type="button" size="sm" variant="ghost" title={label} aria-label={label}
        className="touch-target h-7 w-7 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        onClick={() => onRemoveElement(id)}>
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    );
  }

  function setLocaleField(key: "label" | "headline", value: string) {
    onChange({ [key]: writeLocalized(slide[key], locale, value) } as Partial<Slide>);
  }

  return (
    <div className="flex h-full flex-col">
      <div className={cn("border-b", embedded ? "px-3 pb-2" : "p-3")}>
        {!embedded && (
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Screen settings</h2>
            <span className="text-xs uppercase tracking-wide text-muted-foreground">
              editing · {locale.toUpperCase()}
            </span>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{layoutHint(slide.layout, device)}</p>
      </div>

      <div className="flex-1 stack-4 overflow-y-auto p-3">
        <div className="stack-1.5">
          <Label className="text-xs">Layout</Label>
          <Select
            value={slide.layout}
            onValueChange={(layout) => {
              const next = layout as SlideLayout;
              onSelectElement(null);
              onChange({
                layout: next,
                transforms: undefined,
                layoutZ: undefined,
                screenshotSecondary:
                  next === "two-devices" && !companion
                    ? slide.screenshotSecondary || slide.screenshot
                    : slide.screenshotSecondary,
              });
            }}
          >
            <SelectTrigger aria-label="Layout">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {layoutOptions.map(([layout, label]) => (
                <SelectItem key={layout} value={layout}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {isCreative(device) && (
          <p className="rounded-md border border-green-600/30 bg-green-600/5 p-2 text-xs leading-relaxed text-muted-foreground">
            Keep the message and focal art inside the green <span className="font-medium text-foreground">art safe area</span>
            {device === "creative-universal"
              ? "; the backdrop fills the rest. One universal asset is used for both the product page header and search results. The dashed crops are estimates. Check the real result with App Store Connect's Preview tool."
              : "; the backdrop fills the rest."}{" "}
            Write a short brand line here; don&apos;t reuse a long screenshot headline.
          </p>
        )}

        <BackgroundControls slide={isFeatureGraphic ? { ...slide, inverted: slide.inverted ?? true } : slide} theme={theme} onChange={onChange} />

        {!isFeatureGraphic && (
          <div className="stack-1.5">
            <Label className="text-xs">Label</Label>
            <Input
              aria-label="Label"
              value={localeLabel}
              onChange={(e) => setLocaleField("label", e.target.value)}
              placeholder={labelPlaceholder}
            />
          </div>
        )}

        <div className="stack-1.5">
          <div className="flex items-baseline justify-between">
            <Label className="text-xs">{isFeatureGraphic ? "Tagline" : "Headline"}</Label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">newline = break</span>
              <CopyIdeasMenu onPick={(formula) => setLocaleField("headline", formula)} />
            </div>
          </div>
          <Textarea
            aria-label={isFeatureGraphic ? "Tagline" : "Headline"}
            value={localeHeadline}
            onChange={(e) => setLocaleField("headline", e.target.value)}
            rows={3}
            placeholder={headlinePlaceholder}
          />
        </div>

        <TypographySection slide={slide} isFeatureGraphic={isFeatureGraphic} onChange={onChange} />

        {drawn.device && (
          <div className="stack-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{drawn.deviceSecondary ? "Front device screenshot" : "Screenshot"}</Label>
              {removeButton("device", drawn.deviceSecondary ? "Remove front device" : "Remove device")}
            </div>
            <ScreenshotPicker
              label="Primary"
              value={slide.screenshot}
              locale={locale}
              onChange={(v) => onChange({ screenshot: v })}
            />
            <CaptureNote device={device} src={resolveScreenshot(slide.screenshot, locale)} />
          </div>
        )}

        {drawn.deviceSecondary && (
          <div className="stack-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{companion ? `${DEVICES[companion].label} screenshot` : "Back device screenshot"}</Label>
              {removeButton("deviceSecondary", "Remove back device")}
            </div>
            <ScreenshotPicker
              label={companion ? DEVICES[companion].label : "Secondary (back layer)"}
              value={slide.screenshotSecondary || ""}
              locale={locale}
              onChange={(v) => onChange({ screenshotSecondary: v })}
            />
            {companion && (
              <CaptureNote device={companion} src={resolveScreenshot(slide.screenshotSecondary, locale)} />
            )}
          </div>
        )}

        {!isFeatureGraphic && (!drawn.device || !drawn.deviceSecondary) && (
          <Button type="button" variant="outline" size="sm" className="h-8 w-full gap-1.5 text-xs"
            onClick={() => {
              const pair = !!(drawn.device || drawn.deviceSecondary);
              // A promoted back layer may still occupy the second device's
              // default position. Recompose the pair as a single undoable edit.
              onChange({
                layout: pair ? "two-devices" : DEVICES[device].newSlideLayout,
                transforms: undefined,
                layoutZ: undefined,
              });
              onSelectElement(drawn.device ? "deviceSecondary" : "device");
            }}>
            <Plus className="h-3.5 w-3.5" />
            {drawn.device || drawn.deviceSecondary ? (companion ? "Add other display" : "Add second device") : "Add device"}
          </Button>
        )}

        <CalloutControls
          slide={slide}
          device={device}
          orientation={orientation}
          locale={locale}
          available={showsDevice(slide, device)}
          onChange={onChange}
          onSelectElement={onSelectElement}
        />

        {!isFeatureGraphic && (
          <ElementTransformControls
            slide={slide}
            defaultTextColor={slideColors(theme, slide).fg}
            device={device}
            orientation={orientation}
            locale={locale}
            selectedElementId={selectedElementId}
            onChange={onChange}
            onUpdate={onUpdate}
            onSelectElement={onSelectElement}
            onAlignElement={onAlignElement}
            onDuplicateElement={onDuplicateElement}
          />
        )}

        {isFeatureGraphic && (
          <div className="stack-1.5">
            <Label className="text-xs">App icon</Label>
            <ScreenshotPicker label="Icon (shared by every banner)" value={appIcon || ""} onChange={onAppIconChange} />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Shows app icon + name + tagline. Leave the icon blank to use the app&apos;s initial. Name is set in the toolbar.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// iPhone Duo frames show a capture uncropped only when it came from that display.
function CaptureNote({ device, src }: { device: Device; src: string }) {
  if (!isDuoDevice(device)) return null;
  const { w, h } = DEVICES[device].canvas;
  const fits = !src || captureFits(imgSize(src), duoGeometry(device).screenAspect, device);
  return (
    <p className={cn("text-xs leading-relaxed", fits ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400")}>
      {fits
        ? `Use a ${w} × ${h} capture from the ${DEVICES[deviceForOrientation(device, "portrait")].label} display${orientationOf(device, "portrait") === "landscape" ? " in landscape" : ""}.`
        : `This capture isn't ${w} × ${h} (${DEVICES[device].label}), so it is letterboxed, not cropped. Capture on that display.`}
    </p>
  );
}

function CopyIdeasMenu({ onPick }: { onPick: (formula: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="touch-target h-6 gap-1 px-1.5 text-xs text-muted-foreground"
          title="Insert a headline formula, then replace the [bracketed] words"
        >
          <Lightbulb className="h-3 w-3" />
          Copy ideas
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[420px] w-72 overflow-y-auto">
        {COPY_IDEA_SLOTS.map((slot, i) => (
          <React.Fragment key={slot.id}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="text-xs uppercase tracking-wide text-muted-foreground">
              {slot.name}
            </DropdownMenuLabel>
            {slot.ideas.map((idea) => (
              <DropdownMenuItem
                key={idea.formula}
                onSelect={() => onPick(idea.formula)}
                className="flex-col items-start gap-0.5"
              >
                <span className="text-xs font-medium">{idea.formula.replace(/\n/g, " / ")}</span>
                <span className="text-xs text-muted-foreground">{idea.example}</span>
              </DropdownMenuItem>
            ))}
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
