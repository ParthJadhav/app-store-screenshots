"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A panel docked to the bottom of a phone screen. Unlike a dialog it leaves
 * the page above it visible and usable, so a control in the sheet can be
 * judged by what it does to the canvas. Escape, its close button or its
 * trigger put it away; touching the page does not.
 */
const BottomSheet = (props: Omit<DialogPrimitive.DialogProps, "modal">) => <DialogPrimitive.Root modal={false} {...props} />;
const BottomSheetTrigger = DialogPrimitive.Trigger;

const BottomSheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { closeLabel?: string }
>(({ className, children, closeLabel = "Close", ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Content
      ref={ref}
      onInteractOutside={(event) => event.preventDefault()}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 flex max-h-[46dvh] flex-col rounded-t-xl border-t bg-popover text-popover-foreground shadow-[0_-10px_30px_-18px_rgb(0_0_0/0.45)] outline-hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom motion-reduce:animate-none",
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close
        aria-label={closeLabel}
        title={closeLabel}
        className="touch-target absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
BottomSheetContent.displayName = "BottomSheetContent";

const BottomSheetTitle = DialogPrimitive.Title;
const BottomSheetDescription = DialogPrimitive.Description;

export { BottomSheet, BottomSheetContent, BottomSheetDescription, BottomSheetTitle, BottomSheetTrigger };
