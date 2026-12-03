"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { TIME_BUCKET_META } from "@/db/schema";
import type { RecommendationItem } from "@/lib/types";

export interface FeedbackDrawerProps {
  item: RecommendationItem | null;
  sessionId: number | null;
  childId: number | null;
  onClose: () => void;
  onSubmitted: (result: {
    rating: number;
    title: string;
    summaryText: string | null;
  }) => void;
}

interface RatingOption {
  value: 1 | 2 | 3 | 4 | 5;
  label: string;
  bgClass: string;
}

const RATING_OPTIONS: readonly RatingOption[] = [
  { value: 1, label: "Flop", bgClass: "bg-rate-1" },
  { value: 2, label: "Meh", bgClass: "bg-rate-2" },
  { value: 3, label: "Okay", bgClass: "bg-rate-3" },
  { value: 4, label: "Hit", bgClass: "bg-rate-4" },
  { value: 5, label: "Loved", bgClass: "bg-rate-5" },
] as const;

interface FeedbackApiResponse {
  entry?: {
    id: number;
    rating: number;
    title: string;
  };
  preferenceSummary?: {
    summaryText?: string | null;
  } | null;
  error?: string;
}

export function FeedbackDrawer({
  item,
  sessionId,
  childId,
  onClose,
  onSubmitted,
}: FeedbackDrawerProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [item, submitting, onClose]);

  if (!item) {
    return null;
  }

  const bucketMeta = TIME_BUCKET_META[item.timeBucket];

  async function handleSubmit() {
    if (!item || rating === null || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        sessionId,
        sourceType: item.sourceType,
        activityId: item.activityId,
        placeCacheId: item.placeCacheId,
        title: item.title,
        timeBucket: item.timeBucket,
        rating,
        note: note.trim() || null,
      };

      if (childId !== null) {
        payload.childId = childId;
      }

      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as FeedbackApiResponse;

      if (!response.ok) {
        setError(
          data.error || "Could not save your rating right now. Please try again."
        );
        setSubmitting(false);
        return;
      }

      const summaryText = data.preferenceSummary?.summaryText ?? null;
      onSubmitted({
        rating,
        title: item.title,
        summaryText,
      });
    } catch {
      setError("Network error while saving feedback. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-drawer-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-t-3xl border-t border-warm-border bg-card px-5 pt-3 pb-6 safe-bottom shadow-[0_-8px_32px_rgba(42,33,27,0.16)]">
        {/* Sheet grab handle */}
        <div
          className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-warm-border"
          aria-hidden
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full border border-warm-border bg-sand px-2.5 py-0.5 text-[11px] font-semibold text-ink/85">
              {bucketMeta.label} · {bucketMeta.shortLabel}
            </span>
            <h2
              id="feedback-drawer-title"
              className="mt-1.5 font-display text-xl font-semibold leading-snug text-ink"
            >
              {item.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!submitting) onClose();
            }}
            disabled={submitting}
            aria-label="Close feedback drawer"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-linen text-muted transition hover:bg-sand hover:text-ink active:scale-[0.96] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* 5-point Red -> Green rating selector */}
        <div className="mt-5">
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">
            How did it go?
          </p>
          <div
            role="radiogroup"
            aria-label="Activity rating from 1 Flop to 5 Loved"
            className="grid grid-cols-5 gap-2"
          >
            {RATING_OPTIONS.map((option) => {
              const isSelected = rating === option.value;
              const hasSelection = rating !== null;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={submitting}
                  onClick={() => {
                    setRating(option.value);
                    if (error) setError(null);
                  }}
                  className={`flex min-h-[68px] flex-col items-center justify-center rounded-2xl px-1 py-2.5 text-white transition ${option.bgClass} ${
                    isSelected
                      ? "scale-[1.04] opacity-100 ring-2 ring-ink ring-offset-2 ring-offset-card shadow-md"
                      : hasSelection
                        ? "opacity-50 hover:opacity-85 active:scale-[0.97]"
                        : "opacity-90 hover:opacity-100 active:scale-[0.97]"
                  }`}
                >
                  <span className="text-lg font-bold leading-none">
                    {option.value}
                  </span>
                  <span className="mt-1 text-[11px] font-semibold leading-tight">
                    {option.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional short note */}
        <div className="mt-4">
          <label
            htmlFor="feedback-note"
            className="mb-1.5 block text-xs font-semibold text-muted"
          >
            Quick note (optional)
          </label>
          <textarea
            id="feedback-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={3}
            disabled={submitting}
            placeholder="Optional note: e.g. loved splashing for 20 min, got cold fast..."
            className="w-full resize-none rounded-2xl border border-warm-border bg-linen px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/70 transition focus:border-terracotta/60 focus:bg-card focus:outline-none focus:ring-2 focus:ring-terracotta/15 disabled:opacity-60"
          />
          {note.length > 350 && (
            <p className="mt-1 text-right text-[11px] text-muted">
              {note.length}/500
            </p>
          )}
        </div>

        {/* Error state */}
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-2xl border border-rate-1/25 bg-rate-1/10 px-3 py-2 text-xs font-medium text-rate-1"
          >
            {error}
          </p>
        )}

        {/* Submit CTA */}
        <div className="mt-5">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={rating === null || submitting}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-3 text-sm font-semibold text-white transition hover:bg-terracotta-deep active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                <span>Saving…</span>
              </>
            ) : (
              <span>Save Feedback</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
