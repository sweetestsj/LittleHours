"use client";

import {
  Baby,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudRain,
  CloudSun,
  Loader2,
  LocateFixed,
  MapPin,
  Snowflake,
  Sun,
  ThermometerSun,
  TriangleAlert,
} from "lucide-react";
import { formatLocalizedAge, getDictionary } from "@/lib/i18n";
import type {
  ChildProfileView,
  Locale,
  TimeOfDay,
  WeatherCondition,
  WeatherSnapshot,
} from "@/lib/types";

export type GpsStatus =
  | "idle"
  | "locating"
  | "granted"
  | "denied"
  | "unavailable";

export interface ContextStripProps {
  locale?: Locale;
  child: ChildProfileView | null;
  weather: WeatherSnapshot | null;
  timeOfDay?: TimeOfDay | null;
  timeOfDayLabel: string | null;
  locationLabel: string | null;
  gpsStatus: GpsStatus;
  onOpenLocation?: () => void;
  onRequestGps?: () => void;
  onOpenProfile: () => void;
  loading?: boolean;
}

function WeatherIcon({ condition }: { condition: WeatherCondition }) {
  switch (condition) {
    case "sunny":
      return <Sun className="h-4 w-4 shrink-0 text-amber-deep" aria-hidden />;
    case "rainy":
      return <CloudRain className="h-4 w-4 shrink-0 text-sage" aria-hidden />;
    case "cold":
      return <Snowflake className="h-4 w-4 shrink-0 text-muted" aria-hidden />;
    case "hot":
      return (
        <ThermometerSun
          className="h-4 w-4 shrink-0 text-terracotta"
          aria-hidden
        />
      );
    case "mild":
    default:
      return (
        <CloudSun className="h-4 w-4 shrink-0 text-amber-deep" aria-hidden />
      );
  }
}

export function ContextStrip({
  locale = "en",
  child,
  weather,
  timeOfDay,
  timeOfDayLabel,
  locationLabel,
  gpsStatus,
  onOpenLocation,
  onRequestGps,
  onOpenProfile,
  loading = false,
}: ContextStripProps) {
  const dict = getDictionary(locale);
  const isLocating = gpsStatus === "locating";
  const handleLocationTap = onOpenLocation ?? onRequestGps;

  const localizedAge = child
    ? formatLocalizedAge(child.ageMonths, locale)
    : null;

  const resolvedTimeOfDay = timeOfDay
    ? dict.timeOfDay[timeOfDay]
    : timeOfDayLabel;

  const temperatureDisplay = weather
    ? locale === "ko"
      ? `${Math.round(weather.temperatureC)}°C`
      : `${Math.round(weather.temperatureF)}°F`
    : null;

  const cleanCondition = weather
    ? weather.summary.replace(/^\s*-?\d+\s*°[FC]\s*·\s*/i, "").trim()
    : "";

  const weatherDisplay =
    weather && temperatureDisplay
      ? cleanCondition
        ? `${temperatureDisplay} · ${cleanCondition}`
        : temperatureDisplay
      : null;

  const gpsText = (() => {
    if (isLocating) return dict.context.locating;
    if (locationLabel) return locationLabel;
    if (gpsStatus === "granted") return dict.context.usingGps;
    return dict.context.setLocation;
  })();

  const gpsAriaLabel = isLocating
    ? dict.context.locating
    : `${dict.context.changeLocation}: ${gpsText}`;

  return (
    <section
      aria-label={dict.appSubtitle}
      className="rounded-3xl border border-warm-border bg-card/90 p-3 shadow-[0_2px_10px_rgba(42,33,27,0.04)]"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Tappable child profile pill */}
        <button
          type="button"
          onClick={onOpenProfile}
          aria-label={
            child && localizedAge
              ? `${dict.profile.title}: ${child.name}, ${localizedAge}`
              : dict.profile.title
          }
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-terracotta/25 bg-terracotta/10 px-3.5 py-2 text-xs font-semibold text-terracotta-deep transition hover:bg-terracotta/15 active:scale-[0.98]"
        >
          <Baby className="h-4 w-4 shrink-0 text-terracotta" aria-hidden />
          {loading && !child ? (
            <span className="inline-block h-3.5 w-24 animate-pulse rounded-full bg-terracotta/20" />
          ) : (
            <span className="truncate max-w-[180px]">
              {child && localizedAge
                ? `${child.name} · ${localizedAge}`
                : dict.profile.title}
            </span>
          )}
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 opacity-70"
            aria-hidden
          />
        </button>

        {/* Live weather pill */}
        <div
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-warm-border bg-linen px-3.5 py-2 text-xs font-medium text-ink"
          aria-label={weatherDisplay ?? dict.context.weatherLoading}
        >
          {weather && weatherDisplay ? (
            <>
              <WeatherIcon condition={weather.condition} />
              <span>{weatherDisplay}</span>
            </>
          ) : (
            <>
              <CloudSun
                className="h-4 w-4 shrink-0 text-muted/60"
                aria-hidden
              />
              <span className="text-muted">{dict.context.weatherLoading}</span>
            </>
          )}
        </div>

        {/* Time of day pill */}
        {(resolvedTimeOfDay || loading) && (
          <div className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-warm-border bg-linen px-3.5 py-2 text-xs font-medium text-muted">
            <Clock className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
            {resolvedTimeOfDay ? (
              <span>{resolvedTimeOfDay}</span>
            ) : (
              <span className="inline-block h-3.5 w-16 animate-pulse rounded-full bg-sand" />
            )}
          </div>
        )}

        {/* Tappable location / GPS pill */}
        <button
          type="button"
          onClick={() => {
            if (isLocating && !onOpenLocation) return;
            handleLocationTap?.();
          }}
          disabled={isLocating && !onOpenLocation}
          aria-label={gpsAriaLabel}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition active:scale-[0.98] disabled:cursor-wait ${
            gpsStatus === "granted"
              ? "border-sage/30 bg-sage/10 text-sage hover:bg-sage/15"
              : gpsStatus === "denied" || gpsStatus === "unavailable"
                ? "border-amber/30 bg-amber/10 text-amber-deep hover:bg-amber/15"
                : "border-warm-border bg-sand/70 text-ink hover:bg-sand"
          }`}
        >
          {isLocating ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin"
              aria-hidden
            />
          ) : gpsStatus === "granted" ? (
            <LocateFixed className="h-3.5 w-3.5 shrink-0" aria-hidden />
          ) : (
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate max-w-[160px]">{gpsText}</span>
          {!isLocating && (
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 opacity-70"
              aria-hidden
            />
          )}
        </button>
      </div>

      {/* Subtle warm amber advisory line when weather advisory is present */}
      {weather?.advisory && (
        <div
          role="status"
          className="mt-2.5 flex items-start gap-2 rounded-2xl border border-amber/25 bg-amber/12 px-3 py-2 text-xs leading-relaxed text-amber-deep"
        >
          <TriangleAlert
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-deep"
            aria-hidden
          />
          <span>{weather.advisory}</span>
        </div>
      )}
    </section>
  );
}
