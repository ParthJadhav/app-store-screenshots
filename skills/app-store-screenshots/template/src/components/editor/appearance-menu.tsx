"use client";
import * as React from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { APPEARANCES, type Appearance } from "@/lib/appearance";

const OPTIONS: Record<Appearance, { name: string; icon: typeof Sun }> = {
  system: { name: "Match system", icon: Monitor },
  light: { name: "Light", icon: Sun },
  dark: { name: "Dark", icon: Moon },
};

/** Menu rows that choose light, dark or system colours for the editor's interface. */
export function AppearanceItems({ appearance, onChange }: { appearance: Appearance; onChange: (next: Appearance) => void }) {
  return (
    <div role="group" aria-label="Editor appearance">
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Editor appearance</DropdownMenuLabel>
      {APPEARANCES.map((option) => {
        const Icon = OPTIONS[option].icon;
        return (
          <DropdownMenuItem key={option} role="menuitemradio" aria-checked={option === appearance} onSelect={() => onChange(option)} className="gap-2">
            <Icon className="h-4 w-4" />
            <span className="flex-1">{OPTIONS[option].name}</span>
            {option === appearance && <Check className="h-4 w-4" />}
          </DropdownMenuItem>
        );
      })}
    </div>
  );
}
