"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Sparkles,
  UserRound,
} from "lucide-react";
import {
  TIME_BUCKETS,
  TIME_BUCKET_META,
  type TimeBucket,
} from "@/db/schema";
import type {
  ChildProfileView,
  RecommendationItem,
  RecommendationResponse,
} from "@/lib/types";
import { ActivityCard } from "./activity-card";
import { ContextStrip, type GpsStatus } from "./context-strip";
import { FeedbackDrawer } from "./feedback-drawer";
import { HistoryView } from "./history-view";
import { ProfileView } from "./profile-view";
import { RefineBar } from "./refine-bar";

type ActiveTab = "ideas" | "history" | "profile";

interface Coords {
  lat: number;
  lng: number;
}

export interface LittleHoursAppProps {
  initialChild: ChildProfileView | null;
}

export function LittleHoursApp({ initialChild }: LittleHoursAppProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("ideas");
  const [activeBucket, setActiveBucket] = useState<TimeBucket>("quick");

  const [child, setChild] = useState<ChildProfileView | null>(initialChild);
  const [data, setData] = useState<RecommendationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refining, setRefining] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [refineInput, setRefineInput] = useState<string>("");
  const [activePrompt, setActivePrompt] = useState<string | null>(null);

  const [coords, setCoords] = useState<Coords | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("idle");

  const [feedbackItem, setFeedbackItem] = useState<RecommendationItem | null>(
    null
  );
  const [historyRefreshKey, setHistoryRefreshKey] = useState<number>(0);
  const [toast, setToast] = useState<string | null>(null);

  const activeRequestRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4000);
  }, []);

  const fetchRecommendations = useCallback(
    async (opts?: {
      coordsOverride?: Coords | null;
      promptOverride?: string | null;
      isRefinement?: boolean;
      childIdOverride?: number;
    }) => {
      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;

      const useRefine = opts?.isRefinement ?? false;
      if (useRefine) {
        setRefining(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const targetCoords =
        opts && "coordsOverride" in opts ? opts.coordsOverride : coords;
      const targetPrompt =
        opts && "promptOverride" in opts ? opts.promptOverride : activePrompt;
      const targetChildId = opts?.childIdOverride ?? child?.id;

      try {
        const endpoint =
          useRefine && targetPrompt && targetPrompt.trim().length > 0
            ? "/api/recommendations/refine"
            : "/api/recommendations";

        const payload: Record<string, unknown> = {};
        if (targetChildId) payload.childId = targetChildId;
        if (targetCoords) {
          payload.lat = targetCoords.lat;
          payload.lng = targetCoords.lng;
          payload.city = "Nearby";
        }
        if (targetPrompt && targetPrompt.trim().length > 0) {
          payload.refinementPrompt = targetPrompt.trim();
        }
        if (useRefine && data?.sessionId) {
          payload.sessionId = data.sessionId;
        }

        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errBody = await response.json().catch(() => null);
          throw new Error(
            errBody?.error ?? `Could not load recommendations (${response.status})`
          );
        }

        const result = (await response.json()) as RecommendationResponse;
        setData(result);
        setChild(result.child);
        setActivePrompt(result.refinementPrompt);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong loading ideas."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefining(false);
        }
      }
    },
    [activePrompt, child, coords, data]
  );

  const requestGps = useCallback(
    (silent = false) => {
      if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
        setGpsStatus("unavailable");
        return;
      }

      setGpsStatus("locating");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const nextCoords = {
            lat: Number(position.coords.latitude.toFixed(4)),
            lng: Number(position.coords.longitude.toFixed(4)),
          };
          setCoords(nextCoords);
          setGpsStatus("granted");
          void fetchRecommendations({ coordsOverride: nextCoords });
        },
        () => {
          setGpsStatus("denied");
          if (!silent) {
            showToast("Location unavailable — using default area instead.");
          }
        },
        {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 5 * 60 * 1000,
        }
      );
    },
    [fetchRecommendations, showToast]
  );

  // Instant load on open, plus silent GPS check
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void fetchRecommendations({ coordsOverride: null, promptOverride: null });
    requestGps(true);
  }, [fetchRecommendations, requestGps]);

  useEffect(() => {
    return () => {
      activeRequestRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleRefineSubmit = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      handleRefineClear();
      return;
    }
    setRefineInput(trimmed);
    setActivePrompt(trimmed);
    void fetchRecommendations({
      promptOverride: trimmed,
      isRefinement: true,
    });
  };

  const handleRefineClear = () => {
    setRefineInput("");
    setActivePrompt(null);
    void fetchRecommendations({
      promptOverride: null,
      isRefinement: false,
    });
  };

  const handleFeedbackSubmitted = (result: {
    rating: number;
    title: string;
    summaryText: string | null;
  }) => {
    setFeedbackItem(null);
    setHistoryRefreshKey((k) => k + 1);
    showToast(`Saved ${result.rating}/5 for "${result.title}" — learning updated.`);
    // Refresh recommendations in background so the completed activity is marked recent
    void fetchRecommendations();
  };

  const handleProfileUpdated = (updatedChild: ChildProfileView) => {
    setChild(updatedChild);
    showToast(`Updated profile for ${updatedChild.name} (${updatedChild.ageLabel}).`);
    void fetchRecommendations({ childIdOverride: updatedChild.id });
  };

  const activeItems = data?.buckets[activeBucket] ?? [];
  const childAgeMonths = child?.ageMonths ?? data?.child.ageMonths ?? 22;

  return (
    <div className="min-h-dvh bg-linen text-ink safe-top">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-28 pt-4 sm:px-5">
        {/* Compact Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-2xl border border-warm-border bg-card shadow-[0_1px_3px_rgba(42,33,27,0.06)]">
              <Image
                src="/icons/icon-192.png"
                alt="LittleHours icon"
                width={40}
                height={40}
                className="h-full w-full object-cover"
                priority
              />
            </div>
            <div>
              <h1 className="font-display text-xl font-semibold leading-tight tracking-tight text-ink">
                LittleHours
              </h1>
              <p className="text-[11px] font-medium text-muted">
                Zero-screen ideas for right now
              </p>
            </div>
          </div>

          {activeTab === "ideas" && (
            <button
              type="button"
              onClick={() => void fetchRecommendations()}
              disabled={loading || refining}
              aria-label="Refresh recommendations"
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-2xl border border-warm-border bg-card text-muted shadow-[0_1px_2px_rgba(42,33,27,0.04)] transition-colors hover:bg-sand hover:text-ink disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading || refining ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          )}
        </header>

        {/* Live Context Strip */}
        <div className="mt-4">
          <ContextStrip
            child={child}
            weather={data?.context.weather ?? null}
            timeOfDayLabel={data?.context.timeOfDayLabel ?? null}
            locationLabel={data?.context.locationLabel ?? null}
            gpsStatus={gpsStatus}
            onRequestGps={() => requestGps(false)}
            onOpenProfile={() => setActiveTab("profile")}
            loading={loading && !data}
          />
        </div>

        {/* Toast Banner */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 flex items-center gap-2 rounded-2xl border border-sage/30 bg-sage/12 px-3.5 py-2.5 text-xs font-medium text-ink"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-sage" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}

        {/* Main Content */}
        <main className="mt-4 flex flex-1 flex-col">
          {activeTab === "ideas" && (
            <div className="flex flex-col gap-4">
              {/* Real-Time Free-Text Polish Bar */}
              <RefineBar
                value={refineInput}
                onChange={setRefineInput}
                onSubmit={handleRefineSubmit}
                onClear={handleRefineClear}
                activePrompt={activePrompt}
                loading={refining}
              />

              {/* 4 Time-Bucket Selector */}
              <nav aria-label="Activity duration">
                <div className="grid grid-cols-2 gap-2">
                  {TIME_BUCKETS.map((bucketId) => {
                    const meta = TIME_BUCKET_META[bucketId];
                    const isSelected = activeBucket === bucketId;
                    const count = data?.buckets[bucketId]?.length ?? 0;

                    return (
                      <button
                        key={bucketId}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setActiveBucket(bucketId)}
                        className={
                          isSelected
                            ? "flex min-h-13 cursor-pointer flex-col items-center justify-center rounded-2xl bg-terracotta px-3 py-2 text-white shadow-[0_2px_8px_rgba(200,98,59,0.24)] transition-all"
                            : "flex min-h-13 cursor-pointer flex-col items-center justify-center rounded-2xl border border-warm-border bg-card px-3 py-2 text-ink transition-colors hover:bg-sand/70"
                        }
                      >
                        <span className="text-sm font-semibold leading-tight">
                          {meta.label}
                        </span>
                        <span
                          className={
                            isSelected
                              ? "mt-0.5 text-[11px] text-white/85"
                              : "mt-0.5 text-[11px] text-muted"
                          }
                        >
                          {meta.durationRange}
                          {data ? ` · ${count}` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </nav>

              {/* Error State */}
              {error && (
                <div className="rounded-3xl border border-rate-1/30 bg-card p-4 text-sm text-ink">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-rate-1"
                      aria-hidden="true"
                    />
                    <div className="flex-1">
                      <p className="font-semibold">Couldn&apos;t refresh ideas</p>
                      <p className="mt-0.5 text-xs text-muted">{error}</p>
                      <button
                        type="button"
                        onClick={() => void fetchRecommendations()}
                        className="mt-2.5 inline-flex min-h-9 cursor-pointer items-center rounded-xl bg-terracotta px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        Try again
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Loading Skeletons */}
              {loading && !data && (
                <div className="flex flex-col gap-3" aria-label="Loading ideas">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="h-44 animate-pulse rounded-3xl border border-warm-border bg-card/80 p-4"
                    >
                      <div className="h-5 w-32 rounded-full bg-sand" />
                      <div className="mt-3 h-6 w-3/4 rounded-lg bg-sand" />
                      <div className="mt-2 h-4 w-full rounded-lg bg-sand/70" />
                      <div className="mt-4 h-12 w-full rounded-2xl bg-linen" />
                    </div>
                  ))}
                </div>
              )}

              {/* Recommendation Cards */}
              {data && (
                <section
                  aria-label={`${TIME_BUCKET_META[activeBucket].label} recommendations`}
                  className={`flex flex-col gap-3 transition-opacity ${
                    refining ? "opacity-60" : "opacity-100"
                  }`}
                >
                  {activeItems.length === 0 ? (
                    <div className="rounded-3xl border border-warm-border bg-card p-6 text-center">
                      <p className="font-display text-lg font-semibold text-ink">
                        No matches in this bucket
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        Try clearing your refinement filter or switching to
                        another time bucket.
                      </p>
                      {activePrompt && (
                        <button
                          type="button"
                          onClick={handleRefineClear}
                          className="mt-3 inline-flex min-h-10 cursor-pointer items-center rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white"
                        >
                          Reset refinement
                        </button>
                      )}
                    </div>
                  ) : (
                    activeItems.map((item) => (
                      <ActivityCard
                        key={item.id}
                        item={item}
                        childAgeMonths={childAgeMonths}
                        onSelectForFeedback={setFeedbackItem}
                      />
                    ))
                  )}
                </section>
              )}
            </div>
          )}

          {activeTab === "history" && (
            <HistoryView refreshKey={historyRefreshKey} />
          )}

          {activeTab === "profile" && (
            <ProfileView onProfileUpdated={handleProfileUpdated} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-warm-border bg-card/95 backdrop-blur-md safe-bottom"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("ideas")}
            aria-current={activeTab === "ideas" ? "page" : undefined}
            className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-semibold transition-colors ${
              activeTab === "ideas"
                ? "bg-terracotta/10 text-terracotta"
                : "text-muted hover:text-ink"
            }`}
          >
            <Sparkles className="h-5 w-5" aria-hidden="true" />
            <span>Ideas</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            aria-current={activeTab === "history" ? "page" : undefined}
            className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-semibold transition-colors ${
              activeTab === "history"
                ? "bg-terracotta/10 text-terracotta"
                : "text-muted hover:text-ink"
            }`}
          >
            <Clock3 className="h-5 w-5" aria-hidden="true" />
            <span>History</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            aria-current={activeTab === "profile" ? "page" : undefined}
            className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-semibold transition-colors ${
              activeTab === "profile"
                ? "bg-terracotta/10 text-terracotta"
                : "text-muted hover:text-ink"
            }`}
          >
            <UserRound className="h-5 w-5" aria-hidden="true" />
            <span>Profile</span>
          </button>
        </div>
      </nav>

      {/* 5-Point Red -> Green Feedback Bottom Sheet */}
      <FeedbackDrawer
        key={feedbackItem?.id ?? "closed"}
        item={feedbackItem}
        sessionId={data?.sessionId ?? null}
        childId={child?.id ?? null}
        onClose={() => setFeedbackItem(null)}
        onSubmitted={handleFeedbackSubmitted}
      />
    </div>
  );
}
