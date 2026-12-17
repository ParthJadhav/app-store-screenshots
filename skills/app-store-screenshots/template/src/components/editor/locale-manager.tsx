"use client";
import * as React from "react";
import { ClipboardList, Languages, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUGGESTED_LOCALES, cleanLocaleCode, localeName } from "@/lib/locale";

const REVIEW_ACTION = "__review-translations__";
const MANAGE_ACTION = "__manage-languages__";

type Props = {
  locale: string;
  locales: string[];
  onSelect: (locale: string) => void;
  onAdd: (code: string) => void;
  onRemove: (code: string) => void;
  disabled?: boolean;
};

/** The toolbar's language picker. `onManage` opens the dialog that adds and removes languages. */
export const LocaleSelect = React.memo(function LocaleSelect({
  locale,
  locales,
  onSelect,
  onReview,
  onManage,
  disabled,
}: Pick<Props, "locale" | "locales" | "onSelect" | "disabled"> & { onManage: () => void; onReview: () => void }) {
  return (
    <Select value={locale} onValueChange={(next) => {
      if (next === MANAGE_ACTION) onManage();
      else if (next === REVIEW_ACTION) onReview();
      else onSelect(next);
    }} disabled={disabled}>
      <SelectTrigger className="h-8 w-20 text-xs" aria-label="Locale" title={`Language: ${localeName(locale)}`}>
        <SelectValue>{locale.toUpperCase()}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {locales.map((code) => (
          <SelectItem key={code} value={code}>
            <span className="flex items-baseline gap-2">
              <span className="font-medium">{code.toUpperCase()}</span>
              <span className="text-xs text-muted-foreground">{localeName(code)}</span>
            </span>
          </SelectItem>
        ))}
        <SelectSeparator />
        <SelectItem value={REVIEW_ACTION}>
          <span className="flex items-center gap-1.5">
            <ClipboardList className="size-3.5" />
            Review translations…
          </span>
        </SelectItem>
        <SelectItem value={MANAGE_ACTION}>
          <span className="flex items-center gap-1.5">
            <Languages className="h-3.5 w-3.5" />
            Manage languages…
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
  );
});

/** Adds and removes the project's languages. */
export function LanguagesDialog({
  open,
  onOpenChange,
  ...list
}: Pick<Props, "locale" | "locales" | "onAdd" | "onRemove"> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Languages</DialogTitle>
          <DialogDescription>
            Each language has its own copy and exports to its own folder. A screen without copy in a language uses
            English or the first available translation. Put <code className="font-mono text-xs">{"{locale}"}</code> in a screenshot path to use
            a different capture per language.
          </DialogDescription>
        </DialogHeader>
        <LocaleList {...list} />
      </DialogContent>
    </Dialog>
  );
}

function LocaleList({ locale, locales, onAdd, onRemove }: Pick<Props, "locale" | "locales" | "onAdd" | "onRemove">) {
  const [draft, setDraft] = React.useState("");
  const [problem, setProblem] = React.useState<string | null>(null);
  const listId = React.useId();
  const problemId = React.useId();
  const has = (code: string) => locales.some((existing) => existing.toLowerCase() === code.toLowerCase());

  function add(event: React.FormEvent) {
    event.preventDefault();
    const code = cleanLocaleCode(draft);
    if (!code) {
      setProblem(draft.trim() ? "Use a language code such as de, pt-BR or zh-Hans." : "Type a language code first.");
      return;
    }
    if (has(code)) {
      setProblem(`${localeName(code)} is already in this project.`);
      return;
    }
    onAdd(code);
    setDraft("");
    setProblem(null);
  }

  return (
    <div className="stack-3">
      <ul aria-label="Project languages" className="max-h-[40dvh] divide-y overflow-y-auto rounded-md border">
        {locales.map((code) => (
          <li key={code} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="w-16 shrink-0 font-mono text-xs font-medium">{code}</span>
            <span className="min-w-0 flex-1 truncate">{localeName(code)}</span>
            {code === locale && <span className="text-xs text-muted-foreground">editing</span>}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="touch-target h-7 w-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              disabled={locales.length < 2}
              onClick={() => onRemove(code)}
              aria-label={`Remove ${localeName(code)}`}
              title={locales.length < 2 ? "A project keeps at least one language" : `Remove ${localeName(code)} and its copy (undoable)`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="stack-1.5">
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setProblem(null);
            }}
            list={listId}
            placeholder="Language code, e.g. de"
            aria-label="Language code to add"
            aria-invalid={!!problem}
            aria-describedby={problem ? problemId : undefined}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="h-9"
          />
          <datalist id={listId}>
            {SUGGESTED_LOCALES.filter((code) => !has(code)).map((code) => (
              <option key={code} value={code}>
                {localeName(code)}
              </option>
            ))}
          </datalist>
          <Button type="submit" size="sm" className="h-9 shrink-0 gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
        {problem && (
          <p id={problemId} role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
      </form>
    </div>
  );
}
