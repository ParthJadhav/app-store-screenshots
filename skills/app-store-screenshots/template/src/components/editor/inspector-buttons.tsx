"use client";
import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function LayerButton({
  disabled,
  active,
  onClick,
  label,
  shortcut,
  children,
}: {
  disabled: boolean;
  active?: boolean;
  onClick: () => void;
  label: string;
  shortcut?: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn("h-7 px-0", active && "border-foreground/40 bg-accent text-accent-foreground")}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      title={shortcut ? `${label} (⌘/Ctrl+${shortcut})` : label}
      aria-label={label}
    >
      {children}
    </Button>
  );
}

/** Small inline reset affordance. Always occupies its slot so the row doesn't
 * shift when it appears. */
export function ResetButton({
  visible,
  label,
  onClick,
}: {
  visible: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn("hit-area touch-target h-5 w-5 text-muted-foreground [&_svg]:size-3", !visible && "invisible")}
      onClick={onClick}
      title={label}
      aria-label={label}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
    >
      <RotateCcw />
    </Button>
  );
}
