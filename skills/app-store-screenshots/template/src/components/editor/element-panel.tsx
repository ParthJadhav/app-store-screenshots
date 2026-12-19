"use client";
import * as React from "react";
import type { ScreenAlignment } from "@/lib/placement";
import {
  AlignCenter,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  ImagePlus,
  RotateCw,
  Trash2,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { isBuiltInElementId, isImageElementId } from "@/lib/elements";
import { pickText } from "@/lib/locale";
import { defaultTextElementFontSize, textElementFontSizeRange } from "@/lib/typography";
import type { BuiltInElementId, ElementId, ElementTransform, ImageElement, TextElement } from "@/lib/types";
import { ScreenshotPicker } from "./screenshot-picker";
import { LayerButton, ResetButton } from "./inspector-buttons";

const ELEMENT_LABEL: Record<BuiltInElementId, string> = {
  caption: "Headline",
  device: "Device",
  deviceSecondary: "Back device",
  callout: "Magnifier",
};

const ALIGNMENTS = [
  ["left", "Align left edge to screen", AlignHorizontalJustifyStart],
  ["center", "Center horizontally on screen", AlignHorizontalJustifyCenter],
  ["right", "Align right edge to screen", AlignHorizontalJustifyEnd],
  ["top", "Align top edge to screen", AlignVerticalJustifyStart],
  ["middle", "Center vertically on screen", AlignVerticalJustifyCenter],
  ["bottom", "Align bottom edge to screen", AlignVerticalJustifyEnd],
] as const;

export function ActiveElementPanel({
  activeId,
  transform,
  textElement,
  imageElement,
  locale,
  canvas,
  defaultTextColor,
  onAlign,
  onRotate,
  onReorder,
  onDuplicate,
  onTextChange,
  onTextPatch,
  onDeleteText,
  onImagePatch,
  onImageSource,
  onDeleteImage,
}: {
  activeId: ElementId;
  transform: ElementTransform | undefined;
  textElement?: TextElement;
  imageElement?: ImageElement;
  locale: string;
  canvas: { cW: number; cH: number };
  defaultTextColor: string;
  onAlign: (direction: ScreenAlignment) => void;
  onRotate: (rotation: number) => void;
  onReorder: (dir: "front" | "back" | "up" | "down") => void;
  /** Present for overlays, which can be copied; the layout's own elements exist once. */
  onDuplicate?: () => void;
  onTextChange: (value: string) => void;
  onTextPatch: (patch: Partial<TextElement>) => void;
  onDeleteText: () => void;
  onImagePatch: (patch: Partial<ImageElement>) => void;
  onImageSource: (src: string) => void;
  onDeleteImage: () => void;
}) {
  const engaged = !!transform;
  const rotation = transform?.rotation ?? 0;
  const label = elementLabel(activeId);
  return (
    <div className="stack-2 rounded border bg-background/60 p-2.5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-xs font-medium">
          {textElement && <Type className="h-3.5 w-3.5" />}
          {imageElement && <ImagePlus className="h-3.5 w-3.5" />}
          {label}
        </span>
        {textElement || imageElement ? (
          <div className="flex items-center gap-0.5">
            {onDuplicate && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="touch-target h-6 w-6"
                onClick={onDuplicate}
                title={`Duplicate ${textElement ? "text" : "image"} element (⌘D)`}
                aria-label={`Duplicate ${textElement ? "text" : "image"} element`}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="touch-target h-6 w-6 hover:text-destructive"
              onClick={textElement ? onDeleteText : onDeleteImage}
              title={textElement ? "Delete text element" : "Delete image element"}
              aria-label={textElement ? "Delete text element" : "Delete image element"}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : !engaged ? (
          <span className="text-xs text-muted-foreground">drag to enable</span>
        ) : null}
      </div>

      {textElement && (
        <TextElementPanel
          key={textElement.id}
          element={textElement}
          locale={locale}
          canvas={canvas}
          defaultColor={defaultTextColor}
          onTextChange={onTextChange}
          onTextPatch={onTextPatch}
        />
      )}

      {imageElement && (
        <ImageElementPanel element={imageElement} onPatch={onImagePatch} onSourceChange={onImageSource} />
      )}

      <div className="stack-1" role="group" aria-label="Align to screen">
        <span className="text-xs text-muted-foreground">Align to screen</span>
        <div className="grid grid-cols-6 gap-1">
          {ALIGNMENTS.map(([direction, title, Icon]) => (
            <LayerButton key={direction} disabled={!engaged} onClick={() => onAlign(direction)} label={title}>
              <Icon className="h-3.5 w-3.5" />
            </LayerButton>
          ))}
        </div>
      </div>

      <div className="stack-1">
        <div className="flex items-center justify-between">
          <Label className="flex items-center gap-1 text-xs text-muted-foreground">
            <RotateCw className="h-3 w-3" /> Rotation
          </Label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {rotation}°
          </span>
        </div>
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={rotation}
          disabled={!engaged}
          onChange={(e) => onRotate(Number(e.target.value))}
          className="w-full disabled:opacity-50"
          aria-label={`${label} rotation`}
        />
      </div>

      <div className="stack-1">
        <Label className="text-xs text-muted-foreground">Layer</Label>
        <div className="grid grid-cols-4 gap-1">
          <LayerButton disabled={!engaged} onClick={() => onReorder("back")} label="Send to back" shortcut="Alt+[">
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </LayerButton>
          <LayerButton disabled={!engaged} onClick={() => onReorder("down")} label="Send backward" shortcut="[">
            <ChevronDown className="h-3.5 w-3.5" />
          </LayerButton>
          <LayerButton disabled={!engaged} onClick={() => onReorder("up")} label="Bring forward" shortcut="]">
            <ChevronUp className="h-3.5 w-3.5" />
          </LayerButton>
          <LayerButton disabled={!engaged} onClick={() => onReorder("front")} label="Bring to front" shortcut="Alt+]">
            <ArrowUpToLine className="h-3.5 w-3.5" />
          </LayerButton>
        </div>
      </div>
    </div>
  );
}

function ImageElementPanel({
  element,
  onPatch,
  onSourceChange,
}: {
  element: ImageElement;
  onPatch: (patch: Partial<ImageElement>) => void;
  onSourceChange: (src: string) => void;
}) {
  return (
    <div className="stack-2">
      <ScreenshotPicker label="Image" value={element.src} onChange={onSourceChange} />
      <div className="grid grid-cols-2 gap-2">
        <div className="stack-1">
          <Label className="text-xs text-muted-foreground">Fit</Label>
          <Select value={element.fit || "cover"} onValueChange={(fit) => onPatch({ fit: fit as ImageElement["fit"] })}>
            <SelectTrigger className="h-8 text-xs" aria-label="Image fit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="cover">Fill frame</SelectItem>
              <SelectItem value="contain">Whole image</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="stack-1">
          <Label className="text-xs text-muted-foreground">Edge fade</Label>
          <Select
            value={element.fade?.edge || "none"}
            onValueChange={(edge) =>
              onPatch({
                fade:
                  edge === "none"
                    ? undefined
                    : { edge: edge as NonNullable<ImageElement["fade"]>["edge"], amount: element.fade?.amount ?? 35 },
              })
            }
          >
            <SelectTrigger className="h-8 text-xs" aria-label="Edge fade"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              <SelectItem value="top">From top</SelectItem>
              <SelectItem value="bottom">From bottom</SelectItem>
              <SelectItem value="left">From left</SelectItem>
              <SelectItem value="right">From right</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {element.fade && (
        <div className="stack-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs text-muted-foreground">Fade strength</Label>
            <span className="text-xs tabular-nums text-muted-foreground">{Math.round(element.fade.amount)}%</span>
          </div>
          <input
            type="range"
            min={1}
            max={100}
            value={element.fade.amount}
            onChange={(event) => onPatch({ fade: { ...element.fade!, amount: Number(event.target.value) } })}
            className="w-full"
            aria-label="Fade strength"
          />
        </div>
      )}
    </div>
  );
}

function TextElementPanel({
  element,
  locale,
  canvas,
  defaultColor,
  onTextChange,
  onTextPatch,
}: {
  element: TextElement;
  locale: string;
  canvas: { cW: number; cH: number };
  defaultColor: string;
  onTextChange: (value: string) => void;
  onTextPatch: (patch: Partial<TextElement>) => void;
}) {
  // Like the headline field: the locale's own text, with the fallback shown as
  // a placeholder, so clearing a translation doesn't snap back to English.
  const text = element.text?.[locale] ?? "";
  const textPlaceholder = pickText(element.text, locale) || "Overlay text";
  const align = element.align ?? "center";
  const defaultSize = defaultTextElementFontSize(canvas.cW, canvas.cH);
  const range = textElementFontSizeRange(canvas.cW, canvas.cH);
  const hasCustomSize = typeof element.fontSize === "number" && Number.isFinite(element.fontSize);
  // Mirror the canvas: an unset size renders at the canvas-relative default.
  const size = Math.round(hasCustomSize ? (element.fontSize as number) : defaultSize);
  // Keep a value loaded from an older project reachable even if it sits
  // outside the canvas-relative range.
  const sliderMin = Math.min(range.min, size);
  const sliderMax = Math.max(range.max, size);
  // Typing is buffered so intermediate values ("1" on the way to "120") don't
  // get clamped mid-keystroke; the value is committed on blur / Enter.
  const [draft, setDraft] = React.useState<string | null>(null);
  const cancelDraft = React.useRef(false);

  function commitDraft() {
    if (cancelDraft.current) { cancelDraft.current = false; return; }
    if (draft === null) return;
    const n = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(n)) {
      onTextPatch({ fontSize: Math.min(range.max, Math.max(range.min, Math.round(n))) });
    }
    setDraft(null);
  }

  return (
    <div className="stack-2 rounded border bg-muted/30 p-2">
      <div className="stack-1">
        <Label className="text-xs text-muted-foreground">Text</Label>
        <Textarea
          value={text}
          rows={2}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder={textPlaceholder}
          aria-label="Overlay text"
        />
      </div>
      <div className="stack-1">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs text-muted-foreground">Size</Label>
          <ResetButton
            visible={hasCustomSize && size !== defaultSize}
            label={`Reset size to ${defaultSize}px`}
            onClick={() => onTextPatch({ fontSize: undefined })}
          />
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={sliderMin}
            max={sliderMax}
            step={1}
            value={size}
            onChange={(event) => onTextPatch({ fontSize: Number(event.target.value) })}
            onDoubleClick={() => onTextPatch({ fontSize: undefined })}
            className="min-w-0 flex-1 [--gap:0px]"
            aria-label="Text size"
          />
          <div className="relative w-[76px] shrink-0">
            <Input
              type="number"
              min={range.min}
              max={range.max}
              value={draft ?? String(size)}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitDraft}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  cancelDraft.current = true;
                  setDraft(null);
                  event.currentTarget.blur();
                }
              }}
              className="h-8 pr-7 text-xs tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-label="Text size in pixels"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
              px
            </span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-[76px_1fr] gap-2">
        <div className="stack-1">
          <Label className="text-xs text-muted-foreground">Color</Label>
          <Input
            type="color"
            value={element.color || defaultColor}
            className="h-7 cursor-pointer p-0.5"
            onChange={(event) => onTextPatch({ color: event.target.value })}
            aria-label="Text color"
          />
        </div>
        <div className="stack-1">
          <Label className="text-xs text-muted-foreground">Align</Label>
          <div className="grid grid-cols-3 gap-1">
            <LayerButton
              disabled={false}
              active={align === "left"}
              onClick={() => onTextPatch({ align: "left" })}
              label="Align left"
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </LayerButton>
            <LayerButton
              disabled={false}
              active={align === "center"}
              onClick={() => onTextPatch({ align: "center" })}
              label="Align center"
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </LayerButton>
            <LayerButton
              disabled={false}
              active={align === "right"}
              onClick={() => onTextPatch({ align: "right" })}
              label="Align right"
            >
              <AlignRight className="h-3.5 w-3.5" />
            </LayerButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function elementLabel(id: ElementId): string {
  if (isBuiltInElementId(id)) return ELEMENT_LABEL[id];
  if (isImageElementId(id)) return "Image";
  return "Text";
}
