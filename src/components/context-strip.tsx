"use client";

import {
  Baby,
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
import type {
  ChildProfileView,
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
  child: ChildProfileView | null;
  weather: WeatherSnapshot | null;
  timeOfDayLabel: string | null;
  locationLabel: string | null;
  gpsStatus: GpsStatus;
  onRequestGps: () => void;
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
  child,
  weather,
  timeOfDayLabel,
  locationLabel,
  gpsStatus,
  onRequestGps,
  onOpenProfile,
  loading = false,
}: ContextStripProps) {
  const isLocating = gpsStatus === "locating";

  const gpsText = (() => {
    if (isLocating) return "Locating…";
    if (locationLabel) return locationLabel;
    if (gpsStatus === "granted") return "Using GPS";
    if (gpsStatus === "denied") return "Location off";
    if (gpsStatus === "unavailable") return "GPS unavailable";
    return "Use GPS";
  })();

  const gpsAriaLabel = isLocating
    ? "Locating your position"
    : `Update location (currently ${gpsText})`;

  return (
    <section
      aria-label="Current context"
      className="rounded-3xl border border-warm-border bg-card/90 p-3 shadow-[0_2px_10px_rgba(42,33,27,0.04)]"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Tappable child profile pill */}
        <button
          type="button"
          onClick={onOpenProfile}
          aria-label={
            child
              ? `Edit child profile: ${child.name}, ${child.ageLabel}`
              : "Open child profile"
          }
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-terracotta/25 bg-terracotta/10 px-3.5 py-2 text-xs font-semibold text-terracotta-deep transition hover:bg-terracotta/15 active:scale-[0.98]"
        >
          <Baby className="h-4 w-4 shrink-0 text-terracotta" aria-hidden />
          {loading && !child ? (
            <span className="inline-block h-3.5 w-24 animate-pulse rounded-full bg-terracotta/20" />
          ) : (
            <span className="truncate max-w-[180px]">
              {child
                ? `${child.name} · ${child.ageLabel}`
                : "Set up child profile"}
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
          aria-label={
            weather
              ? `Weather: ${Math.round(weather.temperatureF)} degrees Fahrenheit, ${weather.summary}`
              : "Loading weather"
          }
        >
          {weather ? (
            <>
              <WeatherIcon condition={weather.condition} />
              <span>
                {Math.round(weather.temperatureF)}°F · {weather.summary}
              </span>
            </>
          ) : (
            <>
              <CloudSun
                className="h-4 w-4 shrink-0 text-muted/60"
                aria-hidden
              />
              <span className="inline-block h-3.5 w-24 animate-pulse rounded-full bg-sand" />
            </>
          )}
        </div>

        {/* Time of day pill */}
        {(timeOfDayLabel || loading) && (
          <div className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-warm-border bg-linen px-3.5 py-2 text-xs font-medium text-muted">
            <Clock className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
            {timeOfDayLabel ? (
              <span>{timeOfDayLabel}</span>
            ) : (
              <span className="inline-block h-3.5 w-16 animate-pulse rounded-full bg-sand" />
            )}
          </div>
        )}

        {/* Tappable location / GPS pill */}
        <button
          type="button"
          onClick={() => {
            if (!isLocating) {
              onRequestGps();
            }
          }}
          disabled={isLocating}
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
