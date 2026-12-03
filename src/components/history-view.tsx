"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Clock,
  Heart,
  Home,
  MapPin,
  RefreshCw,
  Sparkles,
  ThumbsDown,
} from "lucide-react";
import { TIME_BUCKET_META, type HistorySourceType, type TimeBucket } from "@/db/schema";

export interface HistoryViewProps {
  refreshKey?: number;
}

interface HistoryEntry {
  id: number;
  title: string;
  sourceType: HistorySourceType;
  timeBucket: TimeBucket;
  rating: number | null;
  note: string | null;
  completedAt: number | null;
  createdAt: number;
}

interface PreferenceSummaryView {
  summaryText: string;
  topTags: string[];
  avoidTags: string[];
  ratedCount: number;
  updatedAt: number;
}

interface HistoryApiResponse {
  childId: number;
  history: HistoryEntry[];
  preferenceSummary: PreferenceSummaryView | null;
  sessionsCount: number;
}

const RATING_META: Record<
  1 | 2 | 3 | 4 | 5,
  { label: string; badgeClass: string; textClass: string }
> = {
  1: {
    label: "Flop",
    badgeClass: "bg-rate-1 text-white",
    textClass: "text-rate-1",
  },
  2: {
    label: "Meh",
    badgeClass: "bg-rate-2 text-white",
    textClass: "text-rate-2",
  },
  3: {
    label: "Okay",
    badgeClass: "bg-rate-3 text-ink",
    textClass: "text-amber-deep",
  },
  4: {
    label: "Hit",
    badgeClass: "bg-rate-4 text-white",
    textClass: "text-sage",
  },
  5: {
    label: "Loved",
    badgeClass: "bg-rate-5 text-white",
    textClass: "text-rate-5",
  },
};

function getRatingMeta(rating: number | null) {
  if (rating === 1 || rating === 2 || rating === 3 || rating === 4 || rating === 5) {
    return RATING_META[rating];
  }
  return null;
}

function formatTagLabel(tag: string): string {
  return tag.replace(/[_-]+/g, " ").trim();
}

function formatRelativeDate(timestampMs: number): string {
  const now = Date.now();
  const diffMs = now - timestampMs;

  if (diffMs < 60_000) {
    return "Just now";
  }

  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    const entryDate = new Date(timestampMs);
    const today = new Date(now);
    if (
      entryDate.getFullYear() === today.getFullYear() &&
      entryDate.getMonth() === today.getMonth() &&
      entryDate.getDate() === today.getDate()
    ) {
      return `${diffHours}h ago`;
    }
  }

  const entryDate = new Date(timestampMs);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const startOfEntry = new Date(timestampMs);
  startOfEntry.setHours(0, 0, 0, 0);

  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfEntry.getTime()) / 86_400_000
  );

  if (dayDiff === 1) {
    return "Yesterday";
  }

  if (dayDiff > 1 && dayDiff < 7) {
    return `${dayDiff}d ago`;
  }

  const sameYear = entryDate.getFullYear() === new Date(now).getFullYear();
  return entryDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function getSourceMeta(sourceType: HistorySourceType): {
  label: string;
  isOuting: boolean;
} {
  if (sourceType === "place") {
    return { label: "Outing", isOuting: true };
  }
  if (sourceType === "custom") {
    return { label: "Custom", isOuting: false };
  }
  return { label: "At Home", isOuting: false };
}

function HistorySkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading activity history">
      {/* Learned preferences skeleton */}
      <div className="rounded-3xl border border-warm-border bg-card p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div className="h-6 w-44 animate-pulse rounded-full bg-sand" />
          <div className="flex gap-2">
            <div className="h-6 w-16 animate-pulse rounded-full bg-sand" />
            <div className="h-6 w-20 animate-pulse rounded-full bg-sand" />
          </div>
        </div>
        <div className="mt-4 space-y-2.5">
          <div className="h-4 w-full animate-pulse rounded-full bg-sand" />
          <div className="h-4 w-4/5 animate-pulse rounded-full bg-sand" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <div className="h-7 w-20 animate-pulse rounded-full bg-sand" />
          <div className="h-7 w-24 animate-pulse rounded-full bg-sand" />
          <div className="h-7 w-18 animate-pulse rounded-full bg-sand" />
        </div>
      </div>

      {/* Recent log skeleton */}
      <div className="space-y-3">
        <div className="h-5 w-36 animate-pulse rounded-full bg-sand" />
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="rounded-3xl border border-warm-border bg-card p-4 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 space-y-2.5">
                <div className="h-5 w-2/3 animate-pulse rounded-full bg-sand" />
                <div className="flex gap-2">
                  <div className="h-5 w-16 animate-pulse rounded-full bg-sand" />
                  <div className="h-5 w-14 animate-pulse rounded-full bg-sand" />
                  <div className="h-5 w-16 animate-pulse rounded-full bg-sand" />
                </div>
              </div>
              <div className="h-11 w-16 animate-pulse rounded-2xl bg-sand" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HistoryView({ refreshKey = 0 }: HistoryViewProps) {
  const [data, setData] = useState<HistoryApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchHistory() {
      try {
        const res = await fetch("/api/history", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Could not load your activity history.");
        }

        const json = (await res.json()) as HistoryApiResponse;
        if (!controller.signal.aborted) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong loading history."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void fetchHistory();
    return () => controller.abort();
  }, [refreshKey, retryCount]);

  function handleRetry() {
    setLoading(true);
    setError(null);
    setRetryCount((c) => c + 1);
  }

  if (loading && !data) {
    return <HistorySkeleton />;
  }

  if (error && !data) {
    return (
      <div
        role="alert"
        className="rounded-3xl border border-warm-border bg-card p-6 text-center shadow-xs"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-terracotta/12 text-terracotta">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-3 font-display text-lg font-semibold text-ink">
          Couldn&apos;t load history
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{error}</p>
        <button
          type="button"
          onClick={handleRetry}
          className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] hover:bg-terracotta-deep"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try Again
        </button>
      </div>
    );
  }

  const preferenceSummary = data?.preferenceSummary ?? null;
  const ratedCount = preferenceSummary?.ratedCount ?? 0;
  const sessionsCount = data?.sessionsCount ?? 0;
  const history = data?.history ?? [];
  const hasLearnedPreferences = Boolean(
    preferenceSummary && ratedCount > 0 && preferenceSummary.summaryText.trim()
  );

  return (
    <div className="space-y-6 pb-4">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-terracotta/30 bg-terracotta/8 px-4 py-3 text-sm text-ink"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-terracotta" />
            {error}
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="shrink-0 rounded-xl bg-card px-3 py-1.5 text-xs font-semibold text-terracotta shadow-2xs ring-1 ring-warm-border"
          >
            Retry
          </button>
        </div>
      )}

      {/* Learned Preferences Card */}
      <section
        aria-labelledby="learned-preferences-heading"
        className="rounded-3xl border border-warm-border bg-card p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber/15 text-amber-deep">
              <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="learned-preferences-heading"
                className="font-display text-lg font-semibold leading-tight text-ink"
              >
                Learned Preferences
              </h2>
              <p className="text-xs text-muted">
                Shapes future activity picks automatically
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-ink">
              {ratedCount} {ratedCount === 1 ? "rated" : "rated"}
            </span>
            <span className="inline-flex items-center rounded-full bg-linen px-2.5 py-1 text-xs font-medium text-muted ring-1 ring-warm-border">
              {sessionsCount} {sessionsCount === 1 ? "session" : "sessions"}
            </span>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-ink/90">
          {hasLearnedPreferences && preferenceSummary
            ? preferenceSummary.summaryText
            : "Rate a few activities on the 1–5 scale and LittleHours will start learning what lights up your toddler—and what to skip next time."}
        </p>

        {preferenceSummary &&
          (preferenceSummary.topTags.length > 0 ||
            preferenceSummary.avoidTags.length > 0) && (
            <div className="mt-4 space-y-3 border-t border-warm-border/70 pt-4">
              {preferenceSummary.topTags.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-sage uppercase">
                    <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hits so far</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {preferenceSummary.topTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-full border border-sage/25 bg-sage/12 px-3 py-1 text-xs font-medium capitalize text-sage"
                      >
                        {formatTagLabel(tag)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {preferenceSummary.avoidTags.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-terracotta uppercase">
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Less interested in</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {preferenceSummary.avoidTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-full border border-terracotta/25 bg-terracotta/12 px-3 py-1 text-xs font-medium capitalize text-terracotta"
                      >
                        {formatTagLabel(tag)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
      </section>

      {/* Recent Activity Log */}
      <section aria-labelledby="recent-activity-heading" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2
            id="recent-activity-heading"
            className="font-display text-lg font-semibold text-ink"
          >
            Recent Activity Log
          </h2>
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Updating…
            </span>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-warm-border bg-card/70 px-5 py-8 text-center">
            <p className="font-display text-base font-semibold text-ink">
              No logged activities yet
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Once you try an idea from Today and tap how it went, it&apos;ll
              appear right here.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {history.map((entry) => {
              const ratingMeta = getRatingMeta(entry.rating);
              const sourceMeta = getSourceMeta(entry.sourceType);
              const bucketLabel =
                TIME_BUCKET_META[entry.timeBucket]?.label ?? entry.timeBucket;
              const relativeDate = formatRelativeDate(
                entry.completedAt ?? entry.createdAt
              );

              return (
                <li
                  key={entry.id}
                  className="rounded-3xl border border-warm-border bg-card p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-base font-semibold leading-snug text-ink">
                        {entry.title}
                      </h3>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={
                            sourceMeta.isOuting
                              ? "inline-flex items-center gap-1 rounded-full bg-sage/12 px-2.5 py-0.5 font-medium text-sage"
                              : "inline-flex items-center gap-1 rounded-full bg-sand px-2.5 py-0.5 font-medium text-ink/80"
                          }
                        >
                          {sourceMeta.isOuting ? (
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Home className="h-3 w-3" aria-hidden="true" />
                          )}
                          {sourceMeta.label}
                        </span>

                        <span className="inline-flex items-center gap-1 rounded-full bg-linen px-2.5 py-0.5 font-medium text-muted ring-1 ring-warm-border/80">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {bucketLabel}
                        </span>

                        <span className="px-1 text-muted">{relativeDate}</span>
                      </div>
                    </div>

                    {ratingMeta && entry.rating !== null ? (
                      <div
                        className="flex shrink-0 flex-col items-center"
                        aria-label={`Rated ${entry.rating} out of 5: ${ratingMeta.label}`}
                      >
                        <span
                          className={`inline-flex h-9 min-w-9 items-center justify-center rounded-2xl px-2.5 text-sm font-bold shadow-2xs ${ratingMeta.badgeClass}`}
                        >
                          {entry.rating}
                        </span>
                        <span
                          className={`mt-1 text-[11px] font-semibold ${ratingMeta.textClass}`}
                        >
                          {ratingMeta.label}
                        </span>
                      </div>
                    ) : (
                      <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-xs font-medium text-muted">
                        Unrated
                      </span>
                    )}
                  </div>

                  {entry.note && entry.note.trim().length > 0 && (
                    <blockquote className="mt-3 rounded-2xl border-l-3 border-amber/70 bg-linen px-3.5 py-2.5 text-sm leading-relaxed text-ink/85">
                      &ldquo;{entry.note.trim()}&rdquo;
                    </blockquote>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
