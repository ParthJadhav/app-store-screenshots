"use client";
import * as React from "react";
import { AlertTriangle, Check, ChevronDown, Cloud, ClipboardList, Download, Ellipsis, FlaskConical, Languages, Redo2, RotateCcw, SlidersHorizontal, Undo2, UnfoldHorizontal, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SCREENSHOT_FONTS, THEMES, fontAvailable, screenshotFontFamily, themeById } from "@/lib/constants";
import {
  DEVICES,
  PLATFORMS,
  deviceForOrientation,
  staysStraight,
  orientationOf,
  platformDevices as devicesOf,
  platformOf,
  supportsLandscape,
} from "@/lib/devices";
import type { Device, ImportedFont, Orientation, Platform, Scene, ScreenshotFontId, Theme } from "@/lib/types";
import type { Appearance } from "@/lib/appearance";
import { AppearanceItems } from "./appearance-menu";
import { FontImporter, type FontImporterHandle } from "./font-importer";
import { LanguagesDialog, LocaleSelect } from "./locale-manager";
import { ScenePlayground } from "./scene-playground";

const IMPORT_FONT_ACTION = "__import-font__";

type Props = {
  appName: string;
  setAppName: (v: string) => void;
  themeId: string;
  setThemeId: (v: string) => void;
  connectedCanvas: boolean;
  setConnectedCanvas: (v: boolean) => void;
  scene: Scene | undefined;
  setScene: (scene: Scene | undefined) => void;
  onOpenStyleLab: () => void;
  fontId: ScreenshotFontId;
  setFontId: (v: ScreenshotFontId) => void;
  importedFont?: ImportedFont;
  setImportedFont: (font: ImportedFont) => void;
  locale: string;
  setLocale: (v: string) => void;
  locales: string[];
  onReviewTranslations: () => void;
  onAddLocale: (code: string) => void;
  onRemoveLocale: (code: string) => void;
  device: Device;
  setDevice: (v: Device) => void;
  orientation: Orientation;
  setOrientation: (v: Orientation) => void;
  onExport: (scope: "deck" | "screen" | "all") => void;
  onResetAll: () => void;
  onResetDevice: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  savedAt: number | null;
  saveError: string | null;
  onRetrySave?: () => void;
  /** The save was refused because the project file changed on disk. */
  conflict: boolean;
  onResolveConflict: (keep: "mine" | "disk") => void;
  busy: boolean;
  appearance: Appearance;
  setAppearance: (next: Appearance) => void;
};

// Between a phone and the width where everything fits in one row, the deck's
// looks take a second row, so the device stays beside its platform. The device,
// orientation and locale menus each make the single row longer.
const TOOLBAR_ROWS = {
  short: {
    looks: "contents md:max-[1200px]:order-last md:max-[1200px]:flex md:max-[1200px]:w-full md:max-[1200px]:flex-wrap md:max-[1200px]:items-center md:max-[1200px]:gap-1.5",
    separator: "min-[1200px]:block",
  },
  shortWithLocales: {
    looks: "contents md:max-[1280px]:order-last md:max-[1280px]:flex md:max-[1280px]:w-full md:max-[1280px]:flex-wrap md:max-[1280px]:items-center md:max-[1280px]:gap-1.5",
    separator: "min-[1280px]:block",
  },
  medium: {
    looks: "contents md:max-[1360px]:order-last md:max-[1360px]:flex md:max-[1360px]:w-full md:max-[1360px]:flex-wrap md:max-[1360px]:items-center md:max-[1360px]:gap-1.5",
    separator: "min-[1360px]:block",
  },
  long: {
    looks: "contents md:max-[1760px]:order-last md:max-[1760px]:flex md:max-[1760px]:w-full md:max-[1760px]:flex-wrap md:max-[1760px]:items-center md:max-[1760px]:gap-1.5",
    separator: "min-[1760px]:block",
  },
};

// Memoised with its two long menus: Radix renders a closed Select's items too,
// so without this every keystroke on the canvas re-rendered each theme and font.
export const Toolbar = React.memo(function Toolbar(props: Props) {
  const platform = platformOf(props.device);
  const hasLandscape = supportsLandscape(props.device);
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const [languagesOpen, setLanguagesOpen] = React.useState(false);
  const openLanguages = React.useCallback(() => setLanguagesOpen(true), []);

  const lastByPlatform = React.useRef<Record<Platform, Device>>(
    Object.fromEntries(PLATFORMS.map(({ id }) => [id, id === platform ? props.device : devicesOf(id)[0]])) as Record<Platform, Device>,
  );
  React.useEffect(() => {
    lastByPlatform.current[platform] = props.device;
  }, [platform, props.device]);

  // Paired orientations share one picker entry; the Orientation menu switches.
  const pickerDevice = deviceForOrientation(props.device, "portrait");
  const platformDevices = devicesOf(platform).filter((d) => deviceForOrientation(d, "portrait") === d);
  const hasPicker = platformDevices.length > 1;
  const hasLocales = props.locales.length > 1;
  const rows = TOOLBAR_ROWS[
    !hasPicker ? (hasLocales ? "shortWithLocales" : "short") : hasLandscape || hasLocales ? "long" : "medium"
  ];
  const orientation = orientationOf(props.device, props.orientation);
  const activeTheme = themeById(props.themeId);

  const [importingFont, setImportingFont] = React.useState(false);
  const exportDisabled = props.busy || importingFont;

  return (
    <div className="flex max-h-[65dvh] shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-b bg-card/40 px-3 py-2">
      <Input
        value={props.appName}
        onChange={(e) => props.setAppName(e.target.value)}
        className="h-8 w-[72px] grow md:w-28 md:grow-0 2xl:w-36 border-dashed text-sm font-semibold focus-visible:border-input focus-visible:border-solid focus-visible:bg-background"
        placeholder="App name"
        aria-label="App name"
        title="App name (click to edit)"
        disabled={props.busy}
      />

      <Button type="button" variant={toolsOpen ? "secondary" : "outline"} size="sm"
        className="h-8 gap-1.5 px-2 md:hidden" onClick={() => setToolsOpen(!toolsOpen)}
        aria-expanded={toolsOpen} aria-controls="project-tools">
        <SlidersHorizontal /> <span className="max-[360px]:sr-only">Tools</span>
      </Button>
      <div id="project-tools" className={`${toolsOpen ? "flex" : "hidden"} order-last w-full flex-wrap items-center gap-1.5 border-t pt-2 md:contents`}>
        <span aria-hidden className={`mx-1 hidden h-5 w-px bg-border ${rows.separator}`} />

        <div className={rows.looks}>
          <Button
            type="button"
            variant={props.connectedCanvas ? "secondary" : "outline"}
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs"
            onClick={() => props.setConnectedCanvas(!props.connectedCanvas)}
            aria-pressed={props.connectedCanvas}
            title={
              props.connectedCanvas
                ? "Connected canvas enabled"
                : "Isolated screens; turn on to let elements cross screen edges"
            }
            disabled={props.busy}
          >
            <UnfoldHorizontal className="h-3.5 w-3.5" />
            {props.connectedCanvas ? "Connected" : "Isolated"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 px-2 text-xs"
            onClick={props.onOpenStyleLab}
            disabled={props.busy}
            title="Style Lab: try complete looks for this deck side by side"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Style Lab
          </Button>
          <ScenePlayground scene={props.scene} theme={activeTheme} disabled={props.busy} straightDevices={staysStraight(props.device)} onChange={props.setScene} />

          <ThemeSelect theme={activeTheme} onChange={props.setThemeId} disabled={props.busy} />
          <FontSelect
            fontId={props.fontId}
            importedFont={props.importedFont}
            onChange={props.setFontId}
            onImported={props.setImportedFont}
            importing={importingFont}
            onImportingChange={setImportingFont}
            disabled={props.busy}
          />
        </div>

        <span aria-hidden className="mx-1 hidden h-5 w-px bg-border md:block" />

        <Tabs
          value={platform}
          onValueChange={(p) => {
            if (props.busy) return;
            const next = lastByPlatform.current[p as Platform];
            props.setDevice(next);
          }}
        >
          <TabsList className="h-8 p-0.5">
            {PLATFORMS.map(({ id, label }) => (
              <TabsTrigger key={id} value={id} className="h-7 px-2 text-xs" disabled={props.busy}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {hasPicker && (
          <Select
            value={pickerDevice}
            onValueChange={(v) => {
              // Moving between Duo displays keeps the orientation you're working in.
              const keep = DEVICES[props.device].orientations ? orientation : "portrait";
              props.setDevice(deviceForOrientation(v as Device, keep));
            }}
            disabled={props.busy}
          >
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Device" title="Device">
              <SelectValue placeholder="Device">{DEVICES[pickerDevice].label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {platformDevices.map((d) => (
                <SelectItem key={d} value={d}>{DEVICES[d].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {hasLandscape && (
          <Select
            value={orientation}
            onValueChange={(v) => props.setOrientation(v as Orientation)}
            disabled={props.busy}
          >
            <SelectTrigger className="h-8 w-28 text-xs" aria-label="Orientation">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="portrait">Portrait</SelectItem>
              <SelectItem value="landscape">Landscape</SelectItem>
            </SelectContent>
          </Select>
        )}

        {hasLocales && (
          <LocaleSelect
            locale={props.locale}
            locales={props.locales}
            onSelect={props.setLocale}
            onManage={openLanguages}
            onReview={props.onReviewTranslations}
            disabled={props.busy}
          />
        )}
      </div>
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
        <SaveStatus savedAt={props.savedAt} saveError={props.saveError} />
        {props.saveError && props.conflict ? (
          // Retrying can't succeed here: the file moved on. The user picks a winner.
          <>
            <Button variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={props.busy}
              onClick={() => props.onResolveConflict("disk")} title="Replace what is open with the project file on disk (Undo brings it back)">
              Load disk version
            </Button>
            <Button variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={props.busy}
              onClick={() => props.onResolveConflict("mine")} title="Save what is open over the newer project file">
              Keep mine
            </Button>
          </>
        ) : props.saveError && props.onRetrySave ? (
          <Button variant="ghost" size="sm" disabled={props.busy} onClick={props.onRetrySave}>Retry save</Button>
        ) : null}
        <span aria-hidden className="h-5 w-px bg-border" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={props.onUndo}
          title="Undo (⌘Z)"
          aria-label="Undo"
          disabled={props.busy || !props.canUndo}
        >
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={props.onRedo}
          title="Redo (⌘⇧Z)"
          aria-label="Redo"
          disabled={props.busy || !props.canRedo}
        >
          <Redo2 className="h-4 w-4" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="More" title="Languages, appearance and reset">
              <Ellipsis className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={openLanguages} disabled={props.busy} className="gap-2">
              <Languages className="h-4 w-4" />
              Languages…
            </DropdownMenuItem>
            {props.locales.length > 1 && (
              <DropdownMenuItem onSelect={props.onReviewTranslations} disabled={props.busy} className="gap-2">
                <ClipboardList className="size-4" />
                Review translations…
              </DropdownMenuItem>
            )}
            {/* The narrowest phones have no room for the export button's own menu, so its choices move here. */}
            <div role="group" aria-label="Export" className="min-[361px]:hidden">
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => props.onExport("screen")} disabled={exportDisabled} className="gap-2">
                <Download className="h-4 w-4" />
                Export this screen only
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => props.onExport("all")} disabled={exportDisabled} className="gap-2">
                <Download className="h-4 w-4" />
                Export all devices
              </DropdownMenuItem>
            </div>
            <DropdownMenuSeparator />
            <AppearanceItems appearance={props.appearance} onChange={props.setAppearance} />
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setResetOpen(true)} disabled={props.busy} className="gap-2">
              <RotateCcw className="h-4 w-4" />
              Reset screens…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex">
          <Button
            onClick={() => props.onExport("deck")}
            disabled={exportDisabled}
            size="sm"
            className="h-8 min-[361px]:rounded-r-none"
            aria-label={props.busy ? "Export in progress" : "Export bundle"}
            title="Export every size × locale for this device as a zip"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">{props.busy ? "Exporting…" : "Export bundle"}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                className="h-8 rounded-l-none border-l border-primary-foreground/25 px-1.5 max-[360px]:hidden"
                disabled={exportDisabled}
                aria-label="More export options"
                title="More export options"
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => props.onExport("screen")} className="flex-col items-start gap-0.5">
                <span className="text-sm font-medium">This screen only</span>
                <span className="text-xs text-muted-foreground">The selected screen at every size and locale</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => props.onExport("deck")} className="flex-col items-start gap-0.5">
                <span className="text-sm font-medium">{DEVICES[props.device].label} deck</span>
                <span className="text-xs text-muted-foreground">Every screen of the open device</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => props.onExport("all")} className="flex-col items-start gap-0.5">
                <span className="text-sm font-medium">All devices</span>
                <span className="text-xs text-muted-foreground">Every device whose screens you&apos;ve changed, in one zip</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <LanguagesDialog
        open={languagesOpen}
        onOpenChange={setLanguagesOpen}
        locale={props.locale}
        locales={props.locales}
        onAdd={props.onAddLocale}
        onRemove={props.onRemoveLocale}
      />
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset to defaults?</DialogTitle>
            <DialogDescription>
              Choose whether to reset just <span className="font-medium">{DEVICES[props.device].label}</span> or every device deck. Your canvas edits, uploaded screenshots, and copy will be lost.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setResetOpen(false);
                props.onResetDevice();
              }}
            >
              Reset {DEVICES[props.device].label} only
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setResetOpen(false);
                props.onResetAll();
              }}
            >
              Reset all devices
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
});

const ThemeSelect = React.memo(function ThemeSelect({
  theme,
  onChange,
  disabled,
}: {
  theme: Theme;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <Select value={theme.id} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="h-8 w-36 2xl:w-40 text-xs" title="Theme" aria-label="Theme">
        <SelectValue>
          <ThemeOption theme={theme} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {Object.values(THEMES).map((option) => (
          <SelectItem key={option.id} value={option.id}>
            <ThemeOption theme={option} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
});

const FontSelect = React.memo(function FontSelect({
  fontId,
  importedFont,
  onChange,
  onImported,
  importing,
  onImportingChange,
  disabled,
}: {
  fontId: ScreenshotFontId;
  importedFont?: ImportedFont;
  onChange: (id: ScreenshotFontId) => void;
  onImported: (font: ImportedFont) => void;
  importing: boolean;
  onImportingChange: (importing: boolean) => void;
  disabled: boolean;
}) {
  const importer = React.useRef<FontImporterHandle>(null);
  const fontIds = (Object.keys(SCREENSHOT_FONTS) as ScreenshotFontId[]).filter((id) => fontAvailable(id, importedFont));
  const fontLabel = (id: ScreenshotFontId) =>
    id === "self-hosted" && importedFont?.name ? importedFont.name : SCREENSHOT_FONTS[id].name;

  return (
    <>
      <Select
        value={fontId}
        onValueChange={(next) => {
          if (next === IMPORT_FONT_ACTION) importer.current?.open();
          else onChange(next as ScreenshotFontId);
        }}
        disabled={disabled || importing}
      >
        <SelectTrigger className="h-8 w-32 2xl:w-36 text-xs" title="Screenshot font" aria-label="Screenshot font">
          <SelectValue placeholder="Font">
            <span className="truncate">{importing ? "Importing font…" : fontLabel(fontId)}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {fontIds.map((id) => (
            <SelectItem key={id} value={id}>
              <span style={{ fontFamily: screenshotFontFamily(id) }}>{fontLabel(id)}</span>
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={IMPORT_FONT_ACTION}>
            <span className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              {importedFont ? "Replace imported font…" : "Import font…"}
            </span>
          </SelectItem>
        </SelectContent>
      </Select>
      <FontImporter ref={importer} onImported={onImported} onUploadingChange={onImportingChange} />
    </>
  );
});

function ThemeOption({ theme }: { theme: Theme }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="flex h-4 w-7 shrink-0 overflow-hidden rounded-sm ring-1 ring-black/10"
      >
        <span className="flex-1" style={{ background: theme.bg }} />
        <span className="flex-1" style={{ background: theme.bgAlt }} />
        <span className="w-1.5" style={{ background: theme.accent }} />
      </span>
      <span className="truncate">{theme.name}</span>
    </span>
  );
}

function SaveStatus({ savedAt, saveError }: { savedAt: number | null; saveError: string | null }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  if (saveError) {
    return (
      <span
        className="flex items-center gap-1 text-xs text-destructive"
        title={saveError}
      >
        <AlertTriangle className="h-3.5 w-3.5" /> save failed
      </span>
    );
  }

  if (!savedAt) {
    return (
      <span className="flex items-center gap-1 text-xs text-muted-foreground" title="Not saved yet">
        <Cloud className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">not saved yet</span>
      </span>
    );
  }
  const seconds = Math.max(0, Math.round((now - savedAt) / 1000));
  const label =
    seconds < 5
      ? "saved"
      : seconds < 60
        ? `saved ${seconds}s ago`
        : seconds < 3600
          ? `saved ${Math.round(seconds / 60)}m ago`
          : `saved ${Math.round(seconds / 3600)}h ago`;
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground" title={`Project ${label}`}>
      <Check className="h-3.5 w-3.5 text-green-500" /> <span className="hidden 2xl:inline">{label}</span>
    </span>
  );
}
