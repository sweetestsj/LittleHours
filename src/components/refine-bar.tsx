"use client";

import type { FormEvent } from "react";
import { ArrowRight, Loader2, RotateCcw, Sparkles, X } from "lucide-react";

export interface RefineBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (prompt: string) => void;
  onClear: () => void;
  activePrompt: string | null;
  loading: boolean;
}

const QUICK_CHIPS = [
  "Cranky",
  "No car",
  "Loves water",
  "Quiet pre-nap",
  "Indoor only",
  "Burn energy",
] as const;

function parsePromptTerms(prompt: string): string[] {
  return prompt
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function RefineBar({
  value,
  onChange,
  onSubmit,
  onClear,
  activePrompt,
  loading,
}: RefineBarProps) {
  const activeTermsLower = new Set(
    parsePromptTerms(activePrompt ?? value).map((term) => term.toLowerCase())
  );

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      if (activePrompt) {
        onClear();
      }
      return;
    }
    onSubmit(trimmed);
  }

  function handleChipTap(chip: string) {
    if (loading) return;

    const baseText = value.trim() || activePrompt?.trim() || "";
    const existingTerms = parsePromptTerms(baseText);
    const chipLower = chip.toLowerCase();
    const alreadyPresent = existingTerms.some(
      (term) => term.toLowerCase() === chipLower
    );

    const nextTerms = alreadyPresent
      ? existingTerms.filter((term) => term.toLowerCase() !== chipLower)
      : [...existingTerms, chip];

    const nextPrompt = nextTerms.join(", ");

    if (!nextPrompt) {
      onChange("");
      onClear();
      return;
    }

    onChange(nextPrompt);
    onSubmit(nextPrompt);
  }

  const hasTextOrActive = value.trim().length > 0 || Boolean(activePrompt);

  return (
    <section aria-label="Refine recommendations" className="space-y-2.5">
      <form
        onSubmit={handleFormSubmit}
        className="flex items-center gap-1.5 rounded-2xl border border-warm-border bg-card p-1.5 shadow-[0_2px_10px_rgba(42,33,27,0.04)] transition focus-within:border-terracotta/55 focus-within:ring-2 focus-within:ring-terracotta/15"
      >
        <div className="pl-2.5 text-terracotta/80" aria-hidden>
          <Sparkles className="h-4 w-4" />
        </div>

        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Refine live: e.g. cranky, no car, loves water..."
          aria-label="Refine recommendations"
          disabled={loading}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-sm text-ink placeholder:text-muted/70 focus:outline-none disabled:opacity-60"
        />

        {hasTextOrActive && !loading && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              onClear();
            }}
            aria-label="Clear refinement"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-sand/70 hover:text-ink active:scale-[0.96]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}

        <button
          type="submit"
          disabled={loading || (!value.trim() && !activePrompt)}
          aria-label={loading ? "Updating ideas" : "Apply refinement"}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-terracotta px-3.5 text-sm font-semibold text-white transition hover:bg-terracotta-deep active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <>
              <span>Refine</span>
              <ArrowRight className="h-4 w-4" aria-hidden />
            </>
          )}
        </button>
      </form>

      {/* Horizontal scrollable 1-tap quick-polish chips */}
      <div
        className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label="Quick refinement options"
      >
        {QUICK_CHIPS.map((chip) => {
          const isSelected = activeTermsLower.has(chip.toLowerCase());
          return (
            <button
              key={chip}
              type="button"
              disabled={loading}
              onClick={() => handleChipTap(chip)}
              aria-pressed={isSelected}
              className={`min-h-11 shrink-0 rounded-full border px-3.5 text-xs font-medium transition active:scale-[0.97] disabled:opacity-50 ${
                isSelected
                  ? "border-terracotta bg-terracotta/12 text-terracotta-deep"
                  : "border-warm-border bg-card text-ink hover:bg-sand/70"
              }`}
            >
              {chip}
            </button>
          );
        })}
      </div>

      {/* Active refinement pill */}
      {activePrompt && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-warm-border bg-sand/75 px-3 py-1.5 text-xs text-ink">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 font-semibold text-terracotta-deep">
              Refined:
            </span>
            <span className="truncate text-ink/90">{activePrompt}</span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              onChange("");
              onClear();
            }}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-2.5 font-semibold text-terracotta-deep transition hover:bg-card/80 active:scale-[0.97] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            <span>Reset</span>
          </button>
        </div>
      )}
    </section>
  );
}
