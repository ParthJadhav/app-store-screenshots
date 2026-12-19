"use client";
import * as React from "react";
import type {
  Device,
  ElementId,
  ElementTransform,
  ImageElement,
  Orientation,
  Scene,
  Slide,
  TextElement,
  Theme,
} from "@/lib/types";
import { toImageElementId, toTextElementId } from "@/lib/elements";
import { useImageCache } from "@/lib/image-cache";
import { pickText, resolveScreenshot } from "@/lib/locale";
import { slideColors } from "@/lib/contrast";
import { defaultTextElementFontSize, slideFontScales } from "@/lib/typography";
import { duoCompanion, isDuoDevice, staysStraight } from "@/lib/devices";
import { duoGeometry } from "@/lib/frame-assets";
import { SCREEN_WIDTH_FRACTION, elementZ, getSlideGeometry, elementRects, type Rect } from "@/lib/layouts";
import { frameComponent } from "./device-frames";
import { EditableText } from "./editable-text";
import { ImageElementCanvas } from "./image-element-canvas";
import { Movable } from "./movable";
import { CalloutLoupe, DeviceDepth } from "./scene-layers";

export type EditHandlers = {
  onLabelChange?: (v: string) => void;
  onHeadlineChange?: (v: string) => void;
  onTextElementTextChange?: (id: string, v: string) => void;
  onElementChange?: (id: ElementId, t: ElementTransform) => void;
  onRemoveElement?: (id: ElementId) => void;
  onSelectElement?: (id: ElementId | null) => void;
};

function Caption({
  cW,
  cH,
  slide,
  theme,
  locale,
  editable,
  edit,
  align = "center",
  inverted,
  scene,
  onFocus,
  typeUnit,
  screen,
}: {
  cW: number;
  cH: number;
  slide: Slide;
  theme: Theme;
  locale: string;
  editable?: boolean;
  edit?: EditHandlers;
  align?: "center" | "left";
  inverted?: boolean;
  scene: Scene;
  onFocus?: () => void;
  /** Typography unit; defaults to the canvas's shorter side. */
  typeUnit?: number;
  screen: string;
}) {
  const { fg, accent } = slideColors(theme, { inverted, backgroundColor: slide.backgroundColor });
  const { labelScale, headlineScale } = slideFontScales(slide);
  // Scale typography off the *shorter* dimension so landscape layouts don't
  // produce headlines so tall they overlap the device frame.
  const unit = typeUnit ?? Math.min(cW, cH);
  return (
    // "start" rather than "left" so a left-set caption hugs the right edge in RTL.
    <div style={{ textAlign: align === "left" ? "start" : align, position: "relative", width: "100%" }}>
      <EditableText
        value={pickText(slide.label, locale)}
        editable={editable}
        onChange={edit?.onLabelChange}
        onFocus={onFocus}
        label={`Label${screen}`}
        placeholder="LABEL"
        style={{
          // Floor keeps the label legible on the 422×514 Apple Watch canvas;
          // the per-slide scale is applied on top of the floored base.
          fontSize: Math.max(unit * 0.028, 16) * labelScale,
          fontWeight: 600,
          letterSpacing: Math.max(unit * 0.0015, 0.8) * labelScale,
          color: accent,
          textTransform: "uppercase",
          marginBottom: unit * 0.018,
          minHeight: unit * 0.03,
        }}
      />
      <EditableText
        value={pickText(slide.headline, locale)}
        editable={editable}
        multiline
        onChange={edit?.onHeadlineChange}
        onFocus={onFocus}
        label={`Headline${screen}`}
        placeholder="Headline goes here"
        style={{
          fontSize: unit * 0.092 * headlineScale * scene.headlineScale,
          fontWeight: scene.headlineWeight,
          lineHeight: 0.96,
          letterSpacing: (scene.headlineCase === "upper" ? unit * 0.0015 : -unit * 0.001) * headlineScale,
          textTransform: scene.headlineCase === "upper" ? "uppercase" : undefined,
          color: fg,
        }}
      />
    </div>
  );
}

export const SlideElements = React.memo(function SlideElements({
  slide,
  scene,
  device,
  orientation,
  theme,
  locale,
  editable,
  edit,
  selectedElementId,
  previewScale,
  hideEmpty,
  screenX,
  boundsW,
  boundsH,
  allowCrossScreen,
  screenNumber,
}: {
  slide: Slide;
  scene: Scene;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  editable?: boolean;
  edit?: EditHandlers;
  selectedElementId: ElementId | null;
  previewScale: number;
  hideEmpty?: boolean;
  screenX: number;
  boundsW: number;
  boundsH: number;
  allowCrossScreen: boolean;
  /** 1-based position in the deck, for naming the editable text. */
  screenNumber?: number;
}) {
  const screen = screenNumber ? `, screen ${screenNumber}` : "";
  // Frames, overlays and the magnifier read loaded images from the cache at render.
  useImageCache();
  const screenshot = resolveScreenshot(slide.screenshot, locale);
  const screenshotSecondary = resolveScreenshot(slide.screenshotSecondary, locale);
  const { cW, cH, frameAspect, typeUnit } = getSlideGeometry(slide, device, orientation);
  const Frame = frameComponent(device, orientation);
  const inverted = !!slide.inverted;
  const colors = slideColors(theme, slide);
  const {
    caption: captionRect,
    device: deviceRect,
    deviceSecondary: secondaryRect,
    callout: calloutRect,
  } = elementRects(slide, device, orientation);

  function toGlobal(rect: Rect): Rect {
    return { ...rect, x: rect.x + screenX };
  }

  function toLocal(t: ElementTransform): ElementTransform {
    return { ...t, x: t.x - screenX };
  }

  function renderCaption() {
    if (!captionRect) return null;
    const saved = slide.transforms?.caption;
    const rotation = saved?.rotation ?? 0;
    const zIndex = elementZ(slide, "caption");
    const inner = (
      <Caption
        cW={cW}
        cH={cH}
        slide={slide}
        theme={theme}
        locale={locale}
        editable={editable}
        edit={edit}
        align={scene.captionAlign === "auto" ? captionRect.align || "center" : scene.captionAlign}
        inverted={inverted}
        scene={scene}
        typeUnit={typeUnit}
        screen={screen}
        onFocus={() => edit?.onSelectElement?.("caption")}
      />
    );
    return (
      <Movable
        textLayer
        rect={toGlobal(captionRect)}
        boundsW={boundsW}
        boundsH={boundsH}
        screenW={cW}
        editable={editable}
        previewScale={previewScale}
        rotation={rotation}
        onChange={(t) =>
          edit?.onElementChange?.(
            "caption",
            toLocal({
              ...t,
              rotation: t.rotation ?? rotation,
              zIndex: t.zIndex ?? zIndex,
            }),
          )
        }
        zIndex={zIndex}
        selected={selectedElementId === "caption"}
        onSelect={() => edit?.onSelectElement?.("caption")}
        allowOverflow={allowCrossScreen}
      >
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "flex-start" }}>
          {inner}
        </div>
      </Movable>
    );
  }

  // On iPhone Duo the back device is the same phone in its other state.
  const companion = isDuoDevice(device) ? duoCompanion(device) : null;

  function renderDevice(id: "device" | "deviceSecondary", rect: Rect, src: string, extraStyle?: React.CSSProperties) {
    const DeviceFrame = id === "deviceSecondary" && companion ? frameComponent(companion, orientation) : Frame;
    const aspect = id === "deviceSecondary" && companion ? duoGeometry(companion).aspect : frameAspect;
    const saved = slide.transforms?.[id];
    const rotation = saved?.rotation ?? 0;
    const zIndex = elementZ(slide, id);
    return (
      <Movable
        rect={toGlobal(rect)}
        boundsW={boundsW}
        boundsH={boundsH}
        screenW={cW}
        editable={editable}
        previewScale={previewScale}
        rotation={rotation}
        onChange={(t) =>
          edit?.onElementChange?.(
            id,
            toLocal({
              ...t,
              rotation: t.rotation ?? rotation,
              zIndex: t.zIndex ?? zIndex,
            }),
          )
        }
        lockAspectRatio={aspect}
        zIndex={zIndex}
        allowOverflow
        onRemove={() => edit?.onRemoveElement?.(id)}
        selected={selectedElementId === id}
        onSelect={() => edit?.onSelectElement?.(id)}
      >
        <DeviceDepth scene={staysStraight(device) ? { ...scene, tilt: 0 } : scene} cW={cW} accent={theme.accent}>
          <DeviceFrame
            src={src}
            hideEmpty={hideEmpty}
            style={{ width: "100%", height: "100%", ...extraStyle }}
          />
        </DeviceDepth>
      </Movable>
    );
  }

  function renderCallout(rect: Rect, deviceWidth: number) {
    const callout = slide.callout!;
    const saved = slide.transforms?.callout;
    const rotation = saved?.rotation ?? 0;
    const zIndex = elementZ(slide, "callout");
    return (
      <Movable
        rect={toGlobal(rect)}
        boundsW={boundsW}
        boundsH={boundsH}
        screenW={cW}
        editable={editable}
        previewScale={previewScale}
        rotation={rotation}
        onChange={(t) =>
          edit?.onElementChange?.(
            "callout",
            toLocal({ ...t, rotation: t.rotation ?? rotation, zIndex: t.zIndex ?? zIndex }),
          )
        }
        lockAspectRatio={callout.shape === "circle" ? 1 : undefined}
        zIndex={zIndex}
        allowOverflow
        onRemove={() => edit?.onRemoveElement?.("callout")}
        selected={selectedElementId === "callout"}
        onSelect={() => edit?.onSelectElement?.("callout")}
      >
        <CalloutLoupe
          callout={callout}
          src={screenshot}
          screenWidth={deviceWidth * SCREEN_WIDTH_FRACTION}
          shortSide={Math.min(rect.width, rect.height)}
          cW={cW}
          accent={theme.accent}
          hideEmpty={hideEmpty}
        />
      </Movable>
    );
  }

  function renderTextElement(textElement: TextElement) {
    const elementId = toTextElementId(textElement.id);
    const rect = textElement.transform;
    const rotation = rect.rotation ?? 0;
    const zIndex = elementZ(slide, elementId);
    const textColor = textElement.color || colors.fg;
    return (
      <Movable
        key={textElement.id}
        textLayer
        rect={toGlobal(rect)}
        boundsW={boundsW}
        boundsH={boundsH}
        screenW={cW}
        editable={editable}
        previewScale={previewScale}
        rotation={rotation}
        onChange={(t) =>
          edit?.onElementChange?.(
            elementId,
            toLocal({
              ...t,
              rotation: t.rotation ?? rotation,
              zIndex: t.zIndex ?? zIndex,
            }),
          )
        }
        zIndex={zIndex}
        onRemove={() => edit?.onRemoveElement?.(elementId)}
        selected={selectedElementId === elementId}
        onSelect={() => edit?.onSelectElement?.(elementId)}
        allowOverflow={allowCrossScreen}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent:
              textElement.align === "right"
                ? "flex-end"
                : textElement.align === "left"
                  ? "flex-start"
                  : "center",
            padding: `${Math.min(cW, cH) * 0.012}px`,
          }}
        >
          <EditableText
            value={pickText(textElement.text, locale)}
            editable={editable}
            multiline
            onChange={(value) => edit?.onTextElementTextChange?.(textElement.id, value)}
            onFocus={() => edit?.onSelectElement?.(elementId)}
            label={`Text${screen}`}
            placeholder="Text"
            style={{
              width: "100%",
              color: textColor,
              fontSize: textElement.fontSize ?? defaultTextElementFontSize(cW, cH),
              fontWeight: textElement.fontWeight ?? 700,
              lineHeight: 1.05,
              textAlign: textElement.align ?? "center",
              textShadow: colors.dark ? "0 2px 18px rgba(0,0,0,0.22)" : "0 2px 18px rgba(255,255,255,0.2)",
            }}
          />
        </div>
      </Movable>
    );
  }

  function renderImageElement(imageElement: ImageElement) {
    const elementId = toImageElementId(imageElement.id);
    const rect = imageElement.transform;
    const rotation = rect.rotation ?? 0;
    const zIndex = elementZ(slide, elementId);
    return (
      <Movable
        key={imageElement.id}
        rect={toGlobal(rect)}
        boundsW={boundsW}
        boundsH={boundsH}
        screenW={cW}
        editable={editable}
        previewScale={previewScale}
        rotation={rotation}
        onChange={(t) =>
          edit?.onElementChange?.(
            elementId,
            toLocal({
              ...t,
              rotation: t.rotation ?? rotation,
              zIndex: t.zIndex ?? zIndex,
            }),
          )
        }
        zIndex={zIndex}
        onRemove={() => edit?.onRemoveElement?.(elementId)}
        selected={selectedElementId === elementId}
        onSelect={() => edit?.onSelectElement?.(elementId)}
        allowOverflow={allowCrossScreen}
      >
        <ImageElementCanvas element={imageElement} editable={editable} />
      </Movable>
    );
  }

  return (
    <>
      {secondaryRect &&
        (companion
          // Another display's capture can't stand in for the companion's own.
          ? renderDevice("deviceSecondary", secondaryRect, screenshotSecondary)
          : renderDevice(
              "deviceSecondary",
              secondaryRect,
              screenshotSecondary || screenshot,
              { opacity: 0.85 },
            ))}
      {deviceRect && renderDevice("device", deviceRect, screenshot)}
      {renderCaption()}
      {calloutRect && deviceRect && renderCallout(calloutRect, deviceRect.width)}
      {(slide.imageElements || []).map((element) => renderImageElement(element))}
      {(slide.textElements || []).map((element) => renderTextElement(element))}
    </>
  );
});
