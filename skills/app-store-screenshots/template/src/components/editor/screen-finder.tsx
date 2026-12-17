"use client";
import { Command } from "cmdk";
import { Check, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ALL_DEVICES, DEVICES } from "@/lib/devices";
import { deckInUse } from "@/lib/export-plan";
import { isFeatureGraphic, layoutLabel } from "@/lib/layouts";
import { pickText } from "@/lib/locale";
import type { Device, ProjectState } from "@/lib/types";

type Props = {
  state: ProjectState;
  activeId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (device: Device, id: string) => void;
};

// Equal scores keep screens in deck order. A number jumps to that position
// rather than also matching every headline or device containing the digit.
function matchScreen(_value: string, query: string, [number, ...fields]: string[] = []) {
  const search = query.trim().normalize().toLowerCase();
  const position = /^(?:screen\s+)?#?(\d+)$/.exec(search);
  if (position) return Number(position[1]) === Number(number) ? 1 : 0;
  const text = fields.join(" ").normalize().toLowerCase();
  return search.split(/\s+/).every((word) => word === `#${number}` || text.includes(word)) ? 1 : 0;
}

export function ScreenFinder({ state, activeId, open, onOpenChange, onSelect }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0 gap-1.5 px-2"
          aria-label="Find a screen"
          aria-keyshortcuts="Meta+K Control+K"
          title="Find a screen (⌘K or Ctrl+K)"
        >
          <Search />
          <kbd className="hidden font-sans text-xs text-muted-foreground lg:inline">
            {navigator.platform.startsWith("Mac") ? "⌘K" : "Ctrl K"}
          </kbd>
        </Button>
      </DialogTrigger>
      <DialogContent className="top-[12dvh] w-[calc(100%-1.5rem)] max-w-xl translate-y-0 gap-0 overflow-hidden rounded-xl p-0">
        <DialogTitle className="sr-only">Find a screen</DialogTitle>
        <DialogDescription className="sr-only">
          Search the open deck and other edited decks in the current language. Use the arrow keys and Enter to open a screen.
        </DialogDescription>
        <Command label="Find a screen" filter={matchScreen} className="min-w-0">
          <div className="flex items-center gap-2.5 border-b pl-4 pr-11">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <Command.Input
              placeholder="Text, device or number"
              className="h-12 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
            />
          </div>
          <Command.List label="Screens" className="max-h-[min(55dvh,26rem)] scroll-py-1 overflow-y-auto overscroll-contain p-1.5">
            <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">No matching screens</Command.Empty>
            <ScreenGroups state={state} activeId={activeId} onSelect={(device, id) => {
              onSelect(device, id);
              onOpenChange(false);
            }} />
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog portal so closed search never scans the project during edits.
function ScreenGroups({ state, activeId, onSelect }: Pick<Props, "state" | "activeId" | "onSelect">) {
  const otherDecks = ALL_DEVICES.filter((device) => device !== state.device && deckInUse(state, device));
  return [state.device, ...otherDecks].map((device) => {
    const slides = state.slidesByDevice[device];
    if (!slides?.length) return null;
    const name = DEVICES[device].label;
    return (
      <Command.Group
        key={device}
        value={device}
        heading={<div className="px-2.5 py-2 text-xs font-semibold text-muted-foreground">{name}</div>}
      >
        {slides.map((slide, index) => {
          const number = String(index + 1);
          const current = device === state.device && slide.id === activeId;
          const headline = pickText(slide.headline, state.locale);
          const details = isFeatureGraphic(slide, device)
            ? state.appName
            : [pickText(slide.label, state.locale), ...(slide.textElements || []).map((el) => pickText(el.text, state.locale))]
                .filter(Boolean).join(" · ");
          const layout = layoutLabel(slide.layout, device);
          return (
            <Command.Item
              key={slide.id}
              value={`${device}:${slide.id}`}
              keywords={[number, `Screen ${number}`, name, layout, headline, details]}
              aria-current={current || undefined}
              onSelect={() => onSelect(device, slide.id)}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm data-[selected=true]:bg-accent"
            >
              <span className="w-6 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
                <span className="sr-only">Screen </span>{number}
              </span>
              <div className="min-w-0 flex-1">
                <div dir="auto" className="truncate font-medium">{headline || "Untitled"}</div>
                <div dir="auto" className="truncate text-xs text-muted-foreground">{details || layout}</div>
              </div>
              {current && <Check aria-hidden className="size-4 shrink-0" />}
            </Command.Item>
          );
        })}
      </Command.Group>
    );
  });
}
