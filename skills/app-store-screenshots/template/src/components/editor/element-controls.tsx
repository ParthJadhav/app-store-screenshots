"use client";
import * as React from "react";
import { ImagePlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { canvasSize } from "@/lib/devices";
import { isCopyable, presentElements, topZ } from "@/lib/element-edits";
import { elementZ, getElementTransform } from "@/lib/layouts";
import { nid } from "@/lib/defaults";
import { img } from "@/lib/image-cache";
import {
  isBuiltInElementId,
  imageElementKey,
  isImageElementId,
  isTextElementId,
  toImageElementId,
  textElementKey,
  toTextElementId,
} from "@/lib/elements";
import { writeLocalized } from "@/lib/locale";
import type {
  Device,
  ElementId,
  ElementTransform,
  ImageElement,
  Orientation,
  Slide,
  TextElement,
} from "@/lib/types";
import { ActiveElementPanel } from "./element-panel";

export function ElementTransformControls({
  slide,
  defaultTextColor,
  device,
  orientation,
  locale,
  selectedElementId,
  onChange,
  onUpdate,
  onSelectElement,
  onDuplicateElement,
}: {
  slide: Slide;
  defaultTextColor: string;
  device: Device;
  orientation: Orientation;
  locale: string;
  selectedElementId: ElementId | null;
  onChange: (patch: Partial<Slide>) => void;
  onUpdate: (update: (slide: Slide) => Partial<Slide>) => void;
  onSelectElement: (id: ElementId | null) => void;
  onDuplicateElement: (id: ElementId) => void;
}) {
  const present = presentElements(slide, device, orientation);

  const transforms = slide.transforms || {};
  const activeId =
    selectedElementId && present.includes(selectedElementId) ? selectedElementId : null;
  const activeTransform = activeId
    ? getElementTransform(slide, device, orientation, activeId)
    : undefined;
  const { cW, cH } = canvasSize(device, orientation);
  const activeTextElement =
    activeId && isTextElementId(activeId)
      ? slide.textElements?.find((element) => element.id === textElementKey(activeId))
      : null;
  const activeImageElement =
    activeId && isImageElementId(activeId)
      ? slide.imageElements?.find((element) => element.id === imageElementKey(activeId))
      : null;

  function getTransform(id: ElementId) {
    return getElementTransform(slide, device, orientation, id);
  }

  function patchElement(id: ElementId, patch: Partial<ElementTransform>) {
    const cur = getTransform(id);
    if (!cur) return;
    if (isTextElementId(id)) {
      const textId = textElementKey(id);
      onChange({
        textElements: (slide.textElements || []).map((element) =>
          element.id === textId
            ? { ...element, transform: { ...element.transform, ...patch } }
            : element,
        ),
      });
      return;
    }
    if (isImageElementId(id)) {
      const imageId = imageElementKey(id);
      onUpdate((latest) => ({
        imageElements: (latest.imageElements || []).map((element) =>
          element.id === imageId
            ? { ...element, transform: { ...element.transform, ...patch } }
            : element,
        ),
      }));
      return;
    }
    if (!isBuiltInElementId(id)) return;
    onChange({
      transforms: { ...transforms, [id]: { ...cur, ...patch } },
    });
  }

  function patchTextElement(id: string, patch: Partial<TextElement>) {
    onChange({
      textElements: (slide.textElements || []).map((element) =>
        element.id === id ? { ...element, ...patch } : element,
      ),
    });
  }

  function setTextElementValue(element: TextElement, value: string) {
    patchTextElement(element.id, { text: writeLocalized(element.text, locale, value) });
  }

  function deleteTextElement(element: TextElement) {
    const nextTextElements = (slide.textElements || []).filter((item) => item.id !== element.id);
    onChange({
      textElements: nextTextElements.length > 0 ? nextTextElements : undefined,
    });
    onSelectElement(null);
  }

  // Functional updates: an image upload can finish after the user has moved or
  // resized the overlay, and a patch built from the render-time slide would
  // silently revert that move.
  function patchImageElement(id: string, patch: Partial<ImageElement>) {
    onUpdate((latest) => ({
      imageElements: (latest.imageElements || []).map((element) =>
        element.id === id ? { ...element, ...patch } : element,
      ),
    }));
  }

  // The first image picked for an overlay reshapes its frame to the image's
  // aspect ratio (centred on the old frame), so "Fill frame" doesn't crop a
  // wide logo into a square. Replacing an image keeps the frame as placed.
  const imageRequests = React.useRef(new Map<string, number>());
  React.useEffect(() => () => imageRequests.current.clear(), []);
  async function setImageSource(id: string, src: string) {
    const request = (imageRequests.current.get(id) || 0) + 1;
    imageRequests.current.set(id, request);
    const size = src ? await naturalSize(img(src)) : null;
    if (imageRequests.current.get(id) !== request) return;
    onUpdate((latest) => ({
      imageElements: (latest.imageElements || []).map((element) => {
        if (element.id !== id) return element;
        if (!size || element.src) return { ...element, src };
        return { ...element, src, transform: fitToAspect(element.transform, size.w / size.h, cH * 0.6) };
      }),
    }));
  }

  function deleteImageElement(element: ImageElement) {
    onUpdate((latest) => {
      const nextImageElements = (latest.imageElements || []).filter((item) => item.id !== element.id);
      return { imageElements: nextImageElements.length > 0 ? nextImageElements : undefined };
    });
    onSelectElement(null);
  }

  function addTextElement() {
    const id = nid();
    const zIndex = topZ(slide, device, orientation);
    const element: TextElement = {
      id,
      text: writeLocalized({}, locale, "New text"),
      transform: {
        x: cW * 0.18,
        y: cH * 0.42,
        width: cW * 0.64,
        height: cH * 0.12,
        rotation: 0,
        zIndex,
      },
      fontWeight: 800,
      align: "center",
    };
    onChange({ textElements: [...(slide.textElements || []), element] });
    onSelectElement(toTextElementId(id));
  }

  function addImageElement() {
    const { cW, cH } = canvasSize(device, orientation);
    const id = nid();
    const zIndex = topZ(slide, device, orientation);
    const element: ImageElement = {
      id,
      src: "",
      transform: {
        x: cW * 0.25,
        y: cH * 0.36,
        width: cW * 0.5,
        height: cW * 0.5,
        rotation: 0,
        zIndex,
      },
      fit: "cover",
    };
    onChange({ imageElements: [...(slide.imageElements || []), element] });
    onSelectElement(toImageElementId(id));
  }

  function reorder(id: ElementId, dir: "front" | "back" | "up" | "down") {
    const ranked = [...present].sort((a, b) => {
      return elementZ(slide, a) - elementZ(slide, b);
    });
    const idx = ranked.indexOf(id);
    if (idx === -1) return;
    let target = idx;
    if (dir === "front") target = ranked.length - 1;
    else if (dir === "back") target = 0;
    else if (dir === "up") target = Math.min(ranked.length - 1, idx + 1);
    else if (dir === "down") target = Math.max(0, idx - 1);
    if (target === idx) return;
    ranked.splice(idx, 1);
    ranked.splice(target, 0, id);
    const nextTransforms = { ...transforms };
    const nextTextElements = (slide.textElements || []).map((element) => ({
      ...element,
      transform: { ...element.transform },
    }));
    const nextImageElements = (slide.imageElements || []).map((element) => ({
      ...element,
      transform: { ...element.transform },
    }));
    ranked.forEach((eid, i) => {
      const cur = getTransform(eid);
      if (!cur) return;
      if (isTextElementId(eid)) {
        const textId = textElementKey(eid);
        const textElement = nextTextElements.find((element) => element.id === textId);
        if (textElement) textElement.transform = { ...textElement.transform, zIndex: i + 1 };
      } else if (isImageElementId(eid)) {
        const imageId = imageElementKey(eid);
        const imageElement = nextImageElements.find((element) => element.id === imageId);
        if (imageElement) imageElement.transform = { ...imageElement.transform, zIndex: i + 1 };
      } else if (isBuiltInElementId(eid)) {
        nextTransforms[eid] = { ...cur, zIndex: i + 1 };
      }
    });
    onChange({ transforms: nextTransforms, textElements: nextTextElements, imageElements: nextImageElements });
  }

  return (
    <div className="stack-3 rounded-md border bg-muted/30 p-3">
      <div className="stack-1">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold">Elements</Label>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={addTextElement}
            >
              <Plus className="h-3.5 w-3.5" />
              Text
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={addImageElement}
              title="Add a PNG or JPG overlay (logo, photo, badge)"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Image
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {activeId
            ? "Fine-tune the selected element's rotation and stacking."
            : "Click an element on the canvas to fine-tune its rotation and stacking."}
        </p>
      </div>

      {activeId ? (
        <ActiveElementPanel
          key={activeId}
          activeId={activeId}
          transform={activeTransform}
          textElement={activeTextElement || undefined}
          imageElement={activeImageElement || undefined}
          locale={locale}
          canvas={{ cW, cH }}
          defaultTextColor={defaultTextColor}
          onRotate={(rotation) => patchElement(activeId, { rotation })}
          onReorder={(dir) => reorder(activeId, dir)}
          onDuplicate={isCopyable(activeId) ? () => onDuplicateElement(activeId) : undefined}
          onTextChange={(value) => {
            if (activeTextElement) setTextElementValue(activeTextElement, value);
          }}
          onTextPatch={(patch) => {
            if (activeTextElement) patchTextElement(activeTextElement.id, patch);
          }}
          onDeleteText={() => {
            if (activeTextElement) deleteTextElement(activeTextElement);
          }}
          onImageSource={(src) => {
            if (activeImageElement) void setImageSource(activeImageElement.id, src);
          }}
          onImagePatch={(patch) => {
            if (activeImageElement) patchImageElement(activeImageElement.id, patch);
          }}
          onDeleteImage={() => {
            if (activeImageElement) deleteImageElement(activeImageElement);
          }}
        />
      ) : (
        <div className="rounded border border-dashed bg-background/40 p-4 text-center text-xs text-muted-foreground">
          No element selected
        </div>
      )}
    </div>
  );
}

function naturalSize(src: string): Promise<{ w: number; h: number } | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    const finish = (size: { w: number; h: number } | null) => {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      resolve(size);
    };
    const timeout = setTimeout(() => finish(null), 10000);
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : null);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function fitToAspect(t: ElementTransform, aspect: number, maxHeight: number): ElementTransform {
  let width = t.width;
  let height = width / aspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * aspect;
  }
  return {
    ...t,
    x: t.x + (t.width - width) / 2,
    y: t.y + (t.height - height) / 2,
    width,
    height,
  };
}
