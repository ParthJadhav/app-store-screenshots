"use client";
import * as React from "react";
import type {
  Device,
  ElementId,
  ElementTransform,
  Orientation,
  Scene,
  SelectedElement,
  Slide,
  Theme,
} from "@/lib/types";
import { isDarkColor, slideColors } from "@/lib/contrast";
import { sceneOf } from "@/lib/scene";
import { canvasSize, isCreative } from "@/lib/devices";
import { isFeatureGraphic } from "@/lib/layouts";
import { CreativeGuide, ScreenGuide } from "./canvas-guides";
import { SceneBackdrop } from "./scene-layers";
import { FeatureGraphicCanvas } from "./feature-graphic";
import { SlideElements, type EditHandlers } from "./slide-elements";

type Props = {
  slide: Slide;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily?: string;
  editable?: boolean;
  edit?: EditHandlers;
  selectedElementId?: ElementId | null;
  // Preview scale (1.0 = full size). Used so react-rnd maps drag deltas correctly
  // when the canvas is rendered inside a CSS-transformed container.
  previewScale?: number;
  /** When true, suppress the empty screenshot hint. Used for export. */
  hideEmpty?: boolean;
  scene?: Scene;
  /** Where this screen sits in the full deck, for backdrops that span the strip. */
  stripIndex?: number;
  stripCount?: number;
};

type DeckEditHandlers = {
  onLabelChange?: (slideId: string, v: string) => void;
  onHeadlineChange?: (slideId: string, v: string) => void;
  onTextElementTextChange?: (slideId: string, id: string, v: string) => void;
  onElementChange?: (slideId: string, id: ElementId, t: ElementTransform) => void;
  onRemoveElement?: (id: ElementId) => void;
  onSelectElement?: (element: SelectedElement | null) => void;
  onSelectScreen?: (slideId: string) => void;
};

type DeckCanvasProps = {
  slides: Slide[];
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  appName?: string;
  appIcon?: string;
  fontFamily?: string;
  connectedCanvas?: boolean;
  editable?: boolean;
  edit?: DeckEditHandlers;
  selectedElement?: SelectedElement | null;
  activeSlideId?: string | null;
  previewScale?: number;
  hideEmpty?: boolean;
  showGuides?: boolean;
  scene?: Scene;
  /** When `slides` is a slice of a longer deck: its first index and the deck length. */
  stripStart?: number;
  stripCount?: number;
  /** Single screen shown in a thumbnail or export. Keep deck coordinates even when skipping clipped layers. */
  cropIndex?: number;
};

export function SlideCanvas({
  slide,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  editable,
  edit,
  selectedElementId = null,
  previewScale = 1,
  hideEmpty,
  scene: rawScene,
  stripIndex = 0,
  stripCount = 1,
}: Props) {
  const { cW, cH } = canvasSize(device, orientation);
  const scene = sceneOf(rawScene);

  if (isFeatureGraphic(slide, device)) {
    return (
      <div style={{ width: "100%", height: "100%", fontFamily }}>
        <FeatureGraphicCanvas
          slide={slide}
          cW={cW}
          theme={theme}
          locale={locale}
          appName={appName}
          appIcon={appIcon}
          editable={editable}
          edit={edit}
        />
      </div>
    );
  }

  const handleBackgroundMouseDown = editable
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) edit?.onSelectElement?.(null);
      }
    : undefined;

  return (
    <div
      onMouseDown={handleBackgroundMouseDown}
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        fontFamily,
      }}
    >
      <SlideBackground slide={slide} cW={cW} cH={cH} theme={theme} scene={scene} index={stripIndex} count={stripCount} />
      <SlideElements
        slide={slide}
        scene={scene}
        device={device}
        orientation={orientation}
        theme={theme}
        locale={locale}
        editable={editable}
        edit={edit}
        selectedElementId={selectedElementId}
        previewScale={previewScale}
        hideEmpty={hideEmpty}
        screenX={0}
        boundsW={cW}
        boundsH={cH}
        allowCrossScreen={false}
      />
    </div>
  );
}

export function DeckCanvas({
  slides,
  device,
  orientation,
  theme,
  locale,
  appName,
  appIcon,
  fontFamily,
  connectedCanvas = true,
  editable,
  edit,
  selectedElement = null,
  activeSlideId = null,
  previewScale = 1,
  hideEmpty,
  showGuides = false,
  scene: rawScene,
  stripStart = 0,
  stripCount,
  cropIndex,
}: DeckCanvasProps) {
  const { cW, cH } = canvasSize(device, orientation);
  const scene = sceneOf(rawScene);
  const totalW = Math.max(1, slides.length) * cW;

  return (
    <div
      style={{
        width: totalW,
        height: cH,
        position: "relative",
        overflow: "hidden",
        fontFamily,
      }}
    >
      {slides.map((slide, index) => {
        // Backgrounds and feature graphics always clip to their own screen.
        if (cropIndex !== undefined && index !== cropIndex) return null;
        const screenX = index * cW;
        const active = activeSlideId === slide.id;
        if (isFeatureGraphic(slide, device)) {
          return (
            <div
              key={`${slide.id}-feature`}
              onMouseDown={(e) => {
                if (!editable || e.defaultPrevented) return;
                edit?.onSelectScreen?.(slide.id);
                edit?.onSelectElement?.(null);
              }}
              style={{
                position: "absolute",
                left: screenX,
                top: 0,
                width: cW,
                height: cH,
                overflow: "hidden",
              }}
            >
              <FeatureGraphicCanvas
                slide={slide}
                cW={cW}
                theme={theme}
                locale={locale}
                appName={appName}
                appIcon={appIcon}
                editable={editable}
                screenNumber={index + 1}
                edit={{
                  onHeadlineChange: (v) => edit?.onHeadlineChange?.(slide.id, v),
                  onSelectElement: () => edit?.onSelectScreen?.(slide.id),
                }}
              />
              {showGuides && <ScreenGuide cW={cW} cH={cH} index={index} active={active} />}
            </div>
          );
        }
        return (
          <div
            key={`${slide.id}-bg`}
            onMouseDown={(e) => {
              if (!editable || e.defaultPrevented) return;
              edit?.onSelectScreen?.(slide.id);
              edit?.onSelectElement?.(null);
            }}
            style={{
              position: "absolute",
              left: screenX,
              top: 0,
              width: cW,
              height: cH,
              overflow: "hidden",
            }}
          >
            <SlideBackground slide={slide} cW={cW} cH={cH} theme={theme} scene={scene} index={stripStart + index} count={stripCount ?? slides.length} />
            {showGuides && <ScreenGuide cW={cW} cH={cH} index={index} active={active} />}
          </div>
        );
      })}

      {slides.map((slide, index) => {
        // Connected elements can reach any crop, even from several screens away.
        if (!connectedCanvas && cropIndex !== undefined && index !== cropIndex) return null;
        if (isFeatureGraphic(slide, device)) return null;
        return (
          <DeckSlideElements
            key={`${slide.id}-elements`}
            slide={slide}
            index={index}
            scene={scene}
            device={device}
            orientation={orientation}
            theme={theme}
            locale={locale}
            editable={editable}
            edit={edit}
            selectedElementId={selectedElement?.slideId === slide.id ? selectedElement.elementId : null}
            previewScale={previewScale}
            hideEmpty={hideEmpty}
            connectedCanvas={connectedCanvas}
            cW={cW}
            cH={cH}
            totalW={totalW}
          />
        );
      })}

      {showGuides && isCreative(device) &&
        slides.map((slide, index) => (
          <CreativeGuide key={`${slide.id}-creative-guide`} device={device} cW={cW} cH={cH} left={index * cW} />
        ))}
    </div>
  );
}

// One screen's elements on the deck canvas. Memoised, with handlers bound to
// the screen once: an edit to one screen re-renders that screen alone, in the
// preview and in every thumbnail, instead of the whole deck.
const DeckSlideElements = React.memo(function DeckSlideElements({
  slide,
  index,
  edit,
  editable,
  connectedCanvas,
  cW,
  cH,
  totalW,
  ...shared
}: {
  slide: Slide;
  index: number;
  scene: Scene;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  locale: string;
  editable?: boolean;
  edit?: DeckEditHandlers;
  selectedElementId: ElementId | null;
  previewScale: number;
  hideEmpty?: boolean;
  connectedCanvas: boolean;
  cW: number;
  cH: number;
  totalW: number;
}) {
  const slideId = slide.id;
  const perSlideEdit = React.useMemo<EditHandlers | undefined>(
    () =>
      editable
        ? {
            onLabelChange: (v) => edit?.onLabelChange?.(slideId, v),
            onHeadlineChange: (v) => edit?.onHeadlineChange?.(slideId, v),
            onTextElementTextChange: (id, v) => edit?.onTextElementTextChange?.(slideId, id, v),
            onElementChange: (id, t) => edit?.onElementChange?.(slideId, id, t),
            onRemoveElement: edit?.onRemoveElement,
            onSelectElement: (id) => {
              edit?.onSelectScreen?.(slideId);
              edit?.onSelectElement?.(id ? { slideId, elementId: id } : null);
            },
          }
        : undefined,
    [editable, edit, slideId],
  );

  const elements = (
    <SlideElements
      {...shared}
      slide={slide}
      editable={editable}
      edit={perSlideEdit}
      screenNumber={index + 1}
      screenX={connectedCanvas ? index * cW : 0}
      boundsW={connectedCanvas ? totalW : cW}
      boundsH={cH}
      allowCrossScreen={connectedCanvas}
    />
  );
  if (connectedCanvas) return elements;
  return (
    <div style={{ position: "absolute", left: index * cW, top: 0, width: cW, height: cH, overflow: "hidden" }}>
      {elements}
    </div>
  );
});

const SlideBackground = React.memo(function SlideBackground({
  slide,
  cW,
  cH,
  theme,
  scene,
  index,
  count,
}: {
  slide: Slide;
  cW: number;
  cH: number;
  theme: Theme;
  scene: Scene;
  index: number;
  count: number;
}) {
  const inverted = !!slide.inverted;
  const colors = slideColors(theme, slide);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        color: colors.fg,
      }}
    >
      <SceneBackdrop
        scene={scene}
        theme={theme}
        cW={cW}
        cH={cH}
        index={index}
        count={count}
        base={slide.backgroundColor || (inverted ? theme.bgAlt : theme.bg)}
        fg={colors.fg}
        accent={theme.accent}
        dark={isDarkColor(slide.backgroundColor || (inverted ? theme.bgAlt : theme.bg))}
        inverted={inverted && !slide.backgroundColor}
        blobsInverted={inverted}
      />
    </div>
  );
});
