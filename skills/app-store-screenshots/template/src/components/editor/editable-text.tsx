"use client";
import * as React from "react";

/** Rnd checks this on touchstart and mousedown, before the browser focuses the text. */
export const TEXT_DRAG_CANCEL_SELECTOR = '[contenteditable="plaintext-only"]:not([data-drag-text])';

type Props = {
  value: string;
  editable?: boolean;
  onChange?: (v: string) => void;
  style?: React.CSSProperties;
  multiline?: boolean;
  placeholder?: string;
  onFocus?: () => void;
  /** What a screen reader calls the field while it is editable, e.g. "Headline, screen 2". */
  label?: string;
};

/** Canvas copy that is edited in place. Read-only (and exported as plain text) unless `editable`. */
export function EditableText({ value, editable, onChange, style, multiline = false, placeholder, onFocus, label }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  // True while this element's own input is being committed.
  const typing = React.useRef(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const incoming = value || "";
    if (el.textContent === incoming) return;
    // The element's own typing is left as typed while it has focus: rewriting
    // it would move the caret, and a cleared translation would refill with its
    // fallback mid-edit. A value that arrives any other way (the project file
    // changed on disk, Undo) replaces it even then. Otherwise the canvas would
    // keep showing text the project no longer holds, and the next keystroke
    // would save that stale text over the change.
    if (document.activeElement === el && typing.current) return;
    el.textContent = incoming;
  }, [value]);

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    if (!onChange) return;
    // A cleared contenteditable keeps a placeholder <br>, which innerText
    // reports as "\n"; that would save a blank line instead of clearing.
    // innerText also applies text-transform, which would save "Track runs" as
    // "TRACK RUNS" for good, so the style is lifted while reading.
    const el = e.currentTarget;
    const { textTransform } = el.style;
    el.style.textTransform = "none";
    const raw = el.textContent ? el.innerText : "";
    el.style.textTransform = textTransform;
    const text = (raw || "").replace(/\u00a0/g, " ");
    typing.current = true;
    onChange(multiline ? text : text.replace(/\n/g, ""));
    // React commits this edit before the next task, so any value that arrives
    // after it came from somewhere else.
    setTimeout(() => { typing.current = false; }, 0);
  };

  return (
    <div
      ref={ref}
      // Per-text base direction: RTL copy (ar, he, fa, ur) keeps its
      // punctuation on the correct side without flipping LTR locales.
      dir="auto"
      // Plain text only: pasted or dropped rich text would otherwise keep its
      // colours and fonts on the canvas while the export uses the plain copy.
      contentEditable={editable ? "plaintext-only" : false}
      suppressContentEditableWarning
      // A bare contenteditable <div> has no role, so assistive tech would
      // announce nothing. Read-only copies (thumbnails, export) stay plain text.
      role={editable ? "textbox" : undefined}
      aria-multiline={editable ? multiline : undefined}
      aria-label={editable ? label : undefined}
      data-placeholder={editable ? placeholder : undefined}
      onInput={handleInput}
      onFocus={() => onFocus?.()}
      onBlur={(e) => {
        // Edits skip syncing while focused; catch up so the canvas shows what
        // will export (e.g. clearing a translation falls back to English).
        const incoming = value || "";
        if (e.currentTarget.textContent !== incoming) e.currentTarget.textContent = incoming;
      }}
      onKeyDown={(e) => {
        if (!multiline && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onPointerDown={(e) => {
        if (!editable) return;
        e.stopPropagation();
        // Only an unfocused mouse press can move a layer. Touch always edits,
        // including on a laptop where the primary pointer is a mouse.
        const el = e.currentTarget;
        el.toggleAttribute("data-drag-text", e.pointerType === "mouse" && e.button === 0 && el !== document.activeElement);
      }}
      style={{
        outline: "none",
        whiteSpace: multiline ? "pre-wrap" : "nowrap",
        cursor: editable ? undefined : "default",
        ...style,
      }}
    />
  );
}
