"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Shuffle,
  Sparkles,
  UserRound,
} from "lucide-react";
import { TIME_BUCKETS, type TimeBucket } from "@/db/schema";
import { withBasePath } from "@/lib/base-path";
import {
  BUCKET_STORAGE_KEY,
  formatLocalizedAge,
  getDictionary,
  LOCALE_STORAGE_KEY,
  LOCATION_STORAGE_KEY,
  type SavedLocation,
} from "@/lib/i18n";
import type {
  ChildProfileView,
  Locale,
  RecommendationItem,
  RecommendationResponse,
} from "@/lib/types";
import { ActivityCard } from "./activity-card";
import { ContextStrip, type GpsStatus } from "./context-strip";
import { FeedbackDrawer } from "./feedback-drawer";
import { HistoryView } from "./history-view";
import { LocationModal } from "./location-modal";
import { ProfileView } from "./profile-view";
import { RefineBar } from "./refine-bar";

type ActiveTab = "ideas" | "history" | "profile";

export interface LittleHoursAppProps {
  initialChild: ChildProfileView | null;
}

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "ko" || saved === "en") return saved;
    if (window.navigator.language?.toLowerCase().startsWith("ko")) return "ko";
  } catch {
    // ignore storage errors
  }
  return "en";
}

function readStoredLocation(): SavedLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedLocation>;
    if (
      typeof parsed.lat === "number" &&
      typeof parsed.lng === "number" &&
      typeof parsed.label === "string" &&
      (parsed.mode === "gps" || parsed.mode === "manual")
    ) {
      return {
        lat: parsed.lat,
        lng: parsed.lng,
        label: parsed.label,
        mode: parsed.mode,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function readStoredBucket(): TimeBucket {
  if (typeof window === "undefined") return "one_hour";
  try {
    const saved = window.localStorage.getItem(BUCKET_STORAGE_KEY);
    if (saved && (TIME_BUCKETS as readonly string[]).includes(saved)) {
      return saved as TimeBucket;
    }
  } catch {
    // ignore storage errors
  }
  return "one_hour";
}

export function LittleHoursApp({ initialChild }: LittleHoursAppProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("ideas");
  const [activeBucket, setActiveBucket] = useState<TimeBucket>("one_hour");
  const [locale, setLocale] = useState<Locale>("en");

  const [child, setChild] = useState<ChildProfileView | null>(initialChild);
  const [data, setData] = useState<RecommendationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refining, setRefining] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [refineInput, setRefineInput] = useState<string>("");
  const [activePrompt, setActivePrompt] = useState<string | null>(null);

  const [savedLocation, setSavedLocation] = useState<SavedLocation | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("idle");
  const [locationModalOpen, setLocationModalOpen] = useState<boolean>(false);

  const [feedbackItem, setFeedbackItem] = useState<RecommendationItem | null>(
    null
  );
  const [historyRefreshKey, setHistoryRefreshKey] = useState<number>(0);
  const [toast, setToast] = useState<string | null>(null);

  const activeRequestRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gpsFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastFetchSignatureRef = useRef<string | null>(null);
  const refreshNonceRef = useRef<number>(0);
  const dataRef = useRef<RecommendationResponse | null>(null);
  const localeRef = useRef<Locale>(locale);
  const savedLocationRef = useRef<SavedLocation | null>(savedLocation);
  const activePromptRef = useRef<string | null>(activePrompt);
  const childRef = useRef<ChildProfileView | null>(child);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  useEffect(() => {
    savedLocationRef.current = savedLocation;
  }, [savedLocation]);
  useEffect(() => {
    activePromptRef.current = activePrompt;
  }, [activePrompt]);
  useEffect(() => {
    childRef.current = child;
  }, [child]);

  const dict = getDictionary(locale);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4000);
  }, []);

  const persistLocation = useCallback((next: SavedLocation | null) => {
    setSavedLocation(next);
    savedLocationRef.current = next;
    try {
      if (next) {
        window.localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(LOCATION_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const fetchRecommendations = useCallback(
    async (opts?: {
      locationOverride?: SavedLocation | null;
      promptOverride?: string | null;
      localeOverride?: Locale;
      isRefinement?: boolean;
      isRefreshShuffle?: boolean;
      childIdOverride?: number;
      force?: boolean;
    }) => {
      const useRefine = opts?.isRefinement ?? false;
      const isShuffle = opts?.isRefreshShuffle ?? false;
      const force = opts?.force ?? false;

      const targetLoc =
        opts && "locationOverride" in opts
          ? opts.locationOverride
          : savedLocationRef.current;
      const targetPrompt =
        opts && "promptOverride" in opts
          ? opts.promptOverride
          : activePromptRef.current;
      const targetLocale = opts?.localeOverride ?? localeRef.current;
      const targetChildId = opts?.childIdOverride ?? childRef.current?.id;

      const targetCity =
        targetLoc?.mode === "manual" && targetLoc.label ? targetLoc.label : "";
      const signature = `${targetLoc?.lat.toFixed(2) ?? ""},${targetLoc?.lng.toFixed(2) ?? ""},${targetCity},${targetLocale},${targetPrompt?.trim() ?? ""},${targetChildId ?? ""}`;

      if (!isShuffle && !force && lastFetchSignatureRef.current === signature) {
        return;
      }
      lastFetchSignatureRef.current = signature;

      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;
      let timedOut = false;
      const clientTimeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 35_000);

      if (useRefine) {
        setRefining(true);
      } else if (isShuffle) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      let excludeIds: string[] | undefined;
      let excludeTitles: string[] | undefined;
      let refreshNonce: number | undefined;
      if (isShuffle) {
        refreshNonceRef.current += 1;
        refreshNonce = refreshNonceRef.current;
        const currentBuckets = dataRef.current?.buckets;
        if (currentBuckets) {
          const displayedItems = TIME_BUCKETS.flatMap(
            (b) => currentBuckets[b] ?? []
          );
          excludeIds = displayedItems.map((item) => item.id);
          excludeTitles = Array.from(
            new Set(
              displayedItems
                .map((item) => item.title.trim())
                .filter((title) => title.length > 0)
            )
          );
        }
      }

      try {
        const endpoint =
          useRefine && targetPrompt && targetPrompt.trim().length > 0
            ? withBasePath("/api/recommendations/refine")
            : withBasePath("/api/recommendations");

        const payload: Record<string, unknown> = {
          locale: targetLocale,
        };
        if (targetChildId) payload.childId = targetChildId;
        if (targetLoc) {
          payload.lat = targetLoc.lat;
          payload.lng = targetLoc.lng;
          // Only pass city for explicit manual locations; for GPS let backend reverse-geocode
          if (targetLoc.mode === "manual" && targetLoc.label) {
            payload.city = targetLoc.label;
          }
        }
        if (targetPrompt && targetPrompt.trim().length > 0) {
          payload.refinementPrompt = targetPrompt.trim();
        }
        if (useRefine && dataRef.current?.sessionId) {
          payload.sessionId = dataRef.current.sessionId;
        }
        if (excludeIds && excludeIds.length > 0) {
          payload.excludeIds = excludeIds;
        }
        if (excludeTitles && excludeTitles.length > 0) {
          payload.excludeTitles = excludeTitles;
        }
        if (refreshNonce !== undefined) {
          payload.refreshNonce = refreshNonce;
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

        if (isShuffle) {
          showToast(getDictionary(targetLocale).toastRefreshed);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          if (timedOut) {
            lastFetchSignatureRef.current = null;
            setError("Request timed out — tap Try again.");
            setLoading(false);
            setRefining(false);
            setRefreshing(false);
          }
          return;
        }
        lastFetchSignatureRef.current = null;
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong loading ideas."
        );
      } finally {
        clearTimeout(clientTimeout);
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefining(false);
          setRefreshing(false);
        }
      }
    },
    [showToast]
  );

  const requestGps = useCallback(
    (
      silent = false,
      options?: {
        compareAgainst?: SavedLocation | null;
        onResolved?: (nextLoc: SavedLocation) => void;
        onError?: () => void;
      }
    ) => {
      if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
        setGpsStatus("unavailable");
        if (!silent) {
          showToast(getDictionary(localeRef.current).toastGpsUnavailable);
        }
        options?.onError?.();
        return;
      }

      if (!silent || !options?.compareAgainst) {
        setGpsStatus("locating");
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const nextLoc: SavedLocation = {
            lat: Number(position.coords.latitude.toFixed(4)),
            lng: Number(position.coords.longitude.toFixed(4)),
            label: "",
            mode: "gps",
          };
          persistLocation(nextLoc);
          setGpsStatus("granted");
          setLocationModalOpen(false);
          if (options?.onResolved) {
            options.onResolved(nextLoc);
            return;
          }
          if (options?.compareAgainst) {
            const movedEnough =
              Math.abs(nextLoc.lat - options.compareAgainst.lat) > 0.01 ||
              Math.abs(nextLoc.lng - options.compareAgainst.lng) > 0.01;
            if (!movedEnough) {
              return;
            }
          }
          void fetchRecommendations({ locationOverride: nextLoc });
        },
        () => {
          setGpsStatus("denied");
          if (!silent) {
            showToast(getDictionary(localeRef.current).toastGpsUnavailable);
          }
          options?.onError?.();
        },
        {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 5 * 60 * 1000,
        }
      );
    },
    [fetchRecommendations, persistLocation, showToast]
  );

  // Instant load on open: restore stored locale & location, Strict-Mode-safe
  useEffect(() => {
    let cancelled = false;
    const initialLocale = readStoredLocale();
    const storedLoc = readStoredLocation();
    const storedBucket = readStoredBucket();
    localeRef.current = initialLocale;
    savedLocationRef.current = storedLoc;

    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (initialLocale !== "en") {
        setLocale(initialLocale);
      }
      if (storedBucket !== "one_hour") {
        setActiveBucket(storedBucket);
      }
      if (storedLoc) {
        setSavedLocation(storedLoc);
        if (storedLoc.mode === "gps") {
          setGpsStatus("granted");
        }
        void fetchRecommendations({
          locationOverride: storedLoc,
          promptOverride: null,
          localeOverride: initialLocale,
          force: true,
        });
        if (storedLoc.mode === "gps") {
          requestGps(true, { compareAgainst: storedLoc });
        }
        return;
      }

      // No stored location yet: wait up to 900ms for GPS before falling back to default location
      let fallbackFired = false;
      const fireFallback = () => {
        if (cancelled || fallbackFired) return;
        fallbackFired = true;
        if (gpsFallbackTimerRef.current) {
          clearTimeout(gpsFallbackTimerRef.current);
          gpsFallbackTimerRef.current = null;
        }
        void fetchRecommendations({
          locationOverride: null,
          promptOverride: null,
          localeOverride: initialLocale,
          force: true,
        });
      };

      gpsFallbackTimerRef.current = setTimeout(fireFallback, 900);
      requestGps(true, {
        onResolved: (nextLoc) => {
          if (cancelled) return;
          fallbackFired = true;
          if (gpsFallbackTimerRef.current) {
            clearTimeout(gpsFallbackTimerRef.current);
            gpsFallbackTimerRef.current = null;
          }
          void fetchRecommendations({
            locationOverride: nextLoc,
            promptOverride: null,
            localeOverride: initialLocale,
            force: true,
          });
        },
        onError: () => {
          fireFallback();
        },
      });
    });

    return () => {
      cancelled = true;
      lastFetchSignatureRef.current = null;
      activeRequestRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (gpsFallbackTimerRef.current) {
        clearTimeout(gpsFallbackTimerRef.current);
        gpsFallbackTimerRef.current = null;
      }
    };
  }, [fetchRecommendations, requestGps]);

  const handleSelectBucket = useCallback((bucket: TimeBucket) => {
    setActiveBucket(bucket);
    try {
      window.localStorage.setItem(BUCKET_STORAGE_KEY, bucket);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSelectForFeedback = useCallback((item: RecommendationItem) => {
    setFeedbackItem(item);
    try {
      window.localStorage.setItem(BUCKET_STORAGE_KEY, item.timeBucket);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleLocaleToggle = (nextLocale: Locale) => {
    if (nextLocale === locale) return;
    setLocale(nextLocale);
    localeRef.current = nextLocale;
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
    } catch {
      // ignore storage errors
    }
    void fetchRecommendations({ localeOverride: nextLocale });
  };

  const handleManualLocationSelect = (loc: {
    lat: number;
    lng: number;
    label: string;
  }) => {
    const nextLoc: SavedLocation = {
      lat: loc.lat,
      lng: loc.lng,
      label: loc.label,
      mode: "manual",
    };
    persistLocation(nextLoc);
    setGpsStatus("idle");
    setLocationModalOpen(false);
    showToast(dict.toastLocationUpdated(loc.label));
    void fetchRecommendations({ locationOverride: nextLoc });
  };

  const handleRefreshShuffle = () => {
    void fetchRecommendations({ isRefreshShuffle: true });
  };

  const handleRefineSubmit = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      handleRefineClear();
      return;
    }
    setRefineInput(trimmed);
    setActivePrompt(trimmed);
    activePromptRef.current = trimmed;
    void fetchRecommendations({
      promptOverride: trimmed,
      isRefinement: true,
    });
  };

  const handleRefineClear = () => {
    setRefineInput("");
    setActivePrompt(null);
    activePromptRef.current = null;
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
    showToast(dict.toastSavedFeedback(result.rating, result.title));
    void fetchRecommendations({ force: true });
  };

  const handleProfileUpdated = (updatedChild: ChildProfileView) => {
    setChild(updatedChild);
    childRef.current = updatedChild;
    const ageLabel = formatLocalizedAge(updatedChild.ageMonths, locale);
    showToast(dict.toastUpdatedProfile(updatedChild.name, ageLabel));
    void fetchRecommendations({ childIdOverride: updatedChild.id, force: true });
  };

  const activeItems = data?.buckets[activeBucket] ?? [];
  const childAgeMonths = child?.ageMonths ?? data?.child.ageMonths ?? 22;
  const isGeminiActive = Boolean(data?.provider?.startsWith("gemini"));
  const isBusy = loading || refining || refreshing;

  return (
    <div className="min-h-dvh bg-linen text-ink safe-top">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-28 pt-4 sm:px-5">
        {/* Compact Header with EN | 한국어 Toggle & Refresh */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-2xl border border-warm-border bg-card shadow-[0_1px_3px_rgba(42,33,27,0.06)]">
              <Image
                src={withBasePath("/icons/icon-192.png")}
                alt="LittleHours icon"
                width={40}
                height={40}
                className="h-full w-full object-cover"
                priority
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-semibold leading-tight tracking-tight text-ink">
                LittleHours
              </h1>
              <p className="truncate text-[11px] font-medium text-muted">
                {dict.appSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Bilingual EN | 한국어 Toggle */}
            <div
              role="group"
              aria-label="Language selector"
              className="inline-flex rounded-xl border border-warm-border bg-sand/80 p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                onClick={() => handleLocaleToggle("en")}
                aria-pressed={locale === "en"}
                className={`cursor-pointer rounded-lg px-2 py-1 transition-colors ${
                  locale === "en"
                    ? "bg-card text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleLocaleToggle("ko")}
                aria-pressed={locale === "ko"}
                className={`cursor-pointer rounded-lg px-2 py-1 transition-colors ${
                  locale === "ko"
                    ? "bg-card text-ink shadow-xs"
                    : "text-muted hover:text-ink"
                }`}
              >
                한국어
              </button>
            </div>

            {activeTab === "ideas" && (
              <button
                type="button"
                onClick={handleRefreshShuffle}
                disabled={isBusy}
                aria-label={dict.refreshAria}
                title={dict.refreshAria}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-warm-border bg-card text-muted shadow-[0_1px_2px_rgba(42,33,27,0.04)] transition-colors hover:bg-sand hover:text-ink disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isBusy ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </header>

        {/* Live Context Strip */}
        <div className="mt-4">
          <ContextStrip
            locale={locale}
            child={child}
            weather={data?.context.weather ?? null}
            timeOfDay={data?.context.timeOfDay ?? null}
            timeOfDayLabel={data?.context.timeOfDayLabel ?? null}
            locationLabel={
              data?.context.locationLabel ?? savedLocation?.label ?? null
            }
            gpsStatus={gpsStatus}
            onOpenLocation={() => setLocationModalOpen(true)}
            onOpenProfile={() => setActiveTab("profile")}
            loading={loading && !data}
          />
        </div>

        {/* Provider Status Pill (Gemini AI vs Local Ranker) */}
        {data && activeTab === "ideas" && (
          <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-muted">
            <button
              type="button"
              onClick={() => setActiveTab("profile")}
              className="inline-flex cursor-pointer items-center gap-1.5 font-medium transition-colors hover:text-ink"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isGeminiActive ? "bg-sage" : "bg-amber"
                }`}
                aria-hidden="true"
              />
              <span>
                {isGeminiActive ? dict.providerGemini : dict.providerLocal}
              </span>
            </button>
            {!isGeminiActive && (
              <span className="truncate pl-2 text-[10px] text-muted/85">
                {dict.providerFallbackHint}
              </span>
            )}
          </div>
        )}

        {/* Toast Banner */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 flex items-center gap-2 rounded-2xl border border-sage/30 bg-sage/12 px-3.5 py-2.5 text-xs font-medium text-ink"
          >
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-sage"
              aria-hidden="true"
            />
            <span>{toast}</span>
          </div>
        )}

        {/* Main Content */}
        <main className="mt-3.5 flex flex-1 flex-col">
          {activeTab === "ideas" && (
            <div className="flex flex-col gap-4">
              {/* Real-Time Free-Text Polish Bar */}
              <RefineBar
                locale={locale}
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
                    const meta = dict.timeBuckets[bucketId];
                    const isSelected = activeBucket === bucketId;
                    const count = data?.buckets[bucketId]?.length ?? 0;

                    return (
                      <button
                        key={bucketId}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectBucket(bucketId)}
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
                          {meta.duration}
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
                      <p className="font-semibold">{dict.errorTitle}</p>
                      <p className="mt-0.5 text-xs text-muted">{error}</p>
                      <button
                        type="button"
                        onClick={() => void fetchRecommendations({ force: true })}
                        className="mt-2.5 inline-flex min-h-9 cursor-pointer items-center rounded-xl bg-terracotta px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        {dict.tryAgain}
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
                  aria-label={`${dict.timeBuckets[activeBucket].label} recommendations`}
                  className={`flex flex-col gap-3 transition-opacity ${
                    refining || refreshing ? "opacity-60" : "opacity-100"
                  }`}
                >
                  {activeItems.length === 0 ? (
                    <div className="rounded-3xl border border-warm-border bg-card p-6 text-center">
                      <p className="font-display text-lg font-semibold text-ink">
                        {dict.emptyBucketTitle}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {dict.emptyBucketBody}
                      </p>
                      {activePrompt && (
                        <button
                          type="button"
                          onClick={handleRefineClear}
                          className="mt-3 inline-flex min-h-10 cursor-pointer items-center rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white"
                        >
                          {dict.refine.reset}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {activeItems.map((item) => (
                        <ActivityCard
                          key={item.id}
                          locale={locale}
                          item={item}
                          childAgeMonths={childAgeMonths}
                          onSelectForFeedback={handleSelectForFeedback}
                        />
                      ))}

                      {/* Dedicated Refresh / Shuffle Fresh Ideas CTA */}
                      <button
                        type="button"
                        onClick={handleRefreshShuffle}
                        disabled={isBusy}
                        className="mt-1 flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-warm-border bg-sand/80 px-4 py-3 text-sm font-semibold text-ink transition-colors hover:bg-sand disabled:opacity-60"
                      >
                        <Shuffle
                          className={`h-4 w-4 text-terracotta ${
                            refreshing ? "animate-spin" : ""
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          {refreshing
                            ? dict.freshIdeasLoading
                            : dict.freshIdeasBtn}
                        </span>
                      </button>
                    </>
                  )}
                </section>
              )}
            </div>
          )}

          {activeTab === "history" && (
            <HistoryView locale={locale} refreshKey={historyRefreshKey} />
          )}

          {activeTab === "profile" && (
            <ProfileView
              locale={locale}
              provider={data?.provider ?? null}
              providerNote={data?.providerNote ?? null}
              onProfileUpdated={handleProfileUpdated}
            />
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
            <span>{dict.navIdeas}</span>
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
            <span>{dict.navHistory}</span>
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
            <span>{dict.navProfile}</span>
          </button>
        </div>
      </nav>

      {/* Location Picker Modal (GPS + Manual City Search) */}
      <LocationModal
        key={locationModalOpen ? "loc-open" : "loc-closed"}
        open={locationModalOpen}
        locale={locale}
        currentLabel={
          data?.context.locationLabel ?? savedLocation?.label ?? null
        }
        gpsStatus={gpsStatus}
        onClose={() => setLocationModalOpen(false)}
        onUseGps={() => requestGps(false)}
        onSelectLocation={handleManualLocationSelect}
      />

      {/* 5-Point Red -> Green Feedback Bottom Sheet */}
      <FeedbackDrawer
        key={feedbackItem?.id ?? "closed"}
        locale={locale}
        item={feedbackItem}
        sessionId={data?.sessionId ?? null}
        childId={child?.id ?? null}
        onClose={() => setFeedbackItem(null)}
        onSubmitted={handleFeedbackSubmitted}
      />
    </div>
  );
}
