"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { withBasePath } from "@/lib/base-path";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/types";

export interface LocationModalProps {
  open: boolean;
  locale: Locale;
  currentLabel: string | null;
  gpsStatus: "idle" | "locating" | "granted" | "denied" | "unavailable";
  onClose: () => void;
  onUseGps: () => void;
  onSelectLocation: (loc: { lat: number; lng: number; label: string }) => void;
}

interface SearchLocationResult {
  name: string;
  label: string;
  lat: number;
  lng: number;
  country?: string;
  admin1?: string;
}

interface LocationSearchResponse {
  results?: SearchLocationResult[];
  error?: string;
}

export function LocationModal({
  open,
  locale,
  currentLabel,
  gpsStatus,
  onClose,
  onUseGps,
  onSelectLocation,
}: LocationModalProps) {
  const dict = getDictionary(locale);
  const t = dict.locationModal;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchLocationResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isLocating = gpsStatus === "locating";

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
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
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || searching) return;

    setSearching(true);
    setError(null);
    setHasSearched(false);

    try {
      const params = new URLSearchParams({
        q: trimmed,
        locale,
      });
      const response = await fetch(
        withBasePath(`/api/location/search?${params.toString()}`)
      );
      const data = (await response
        .json()
        .catch(() => ({}))) as LocationSearchResponse;

      if (!response.ok) {
        setError(data.error || t.noResults);
        setResults([]);
        setHasSearched(true);
        return;
      }

      setResults(Array.isArray(data.results) ? data.results : []);
      setHasSearched(true);
    } catch {
      setError(t.noResults);
      setResults([]);
      setHasSearched(true);
    } finally {
      setSearching(false);
    }
  }

  function handleSelect(result: SearchLocationResult) {
    onSelectLocation({
      lat: result.lat,
      lng: result.lng,
      label: result.label,
    });
    setQuery("");
    setResults([]);
    setHasSearched(false);
    setError(null);
    onClose();
  }

  function handleClose() {
    setError(null);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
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
            <h2
              id="location-modal-title"
              className="font-display text-xl font-semibold leading-snug text-ink"
            >
              {t.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {t.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={t.close}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-linen text-muted transition hover:bg-sand hover:text-ink active:scale-[0.96]"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* Current location pill */}
        {currentLabel && (
          <div className="mt-3.5 inline-flex max-w-full items-center gap-2 rounded-full border border-sage/25 bg-sage/10 px-3.5 py-1.5 text-xs font-medium text-sage">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="shrink-0 text-sage/80">{t.currentLabel}:</span>
            <span className="truncate font-semibold text-ink">
              {currentLabel}
            </span>
          </div>
        )}

        {/* Primary GPS CTA */}
        <div className="mt-4">
          <button
            type="button"
            onClick={onUseGps}
            disabled={isLocating}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-terracotta px-4 py-3 text-sm font-semibold text-white transition hover:bg-terracotta-deep active:scale-[0.99] disabled:cursor-wait disabled:opacity-70"
          >
            {isLocating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                <span>{t.locatingGps}</span>
              </>
            ) : (
              <>
                <LocateFixed className="h-4 w-4" aria-hidden />
                <span>{t.useGps}</span>
              </>
            )}
          </button>
        </div>

        {/* Manual city / neighborhood search */}
        <form onSubmit={handleSearch} className="mt-4">
          <div className="flex items-center gap-1.5 rounded-2xl border border-warm-border bg-linen p-1.5 transition focus-within:border-terracotta/60 focus-within:bg-card focus-within:ring-2 focus-within:ring-terracotta/15">
            <div className="pl-2.5 text-muted" aria-hidden>
              <Search className="h-4 w-4" />
            </div>

            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              disabled={searching}
              className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-sm text-ink placeholder:text-muted/70 focus:outline-none disabled:opacity-60"
            />

            {query && !searching && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setResults([]);
                  setHasSearched(false);
                  setError(null);
                }}
                aria-label={t.close}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-sand/70 hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}

            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-ink px-3.5 text-sm font-semibold text-card transition hover:bg-ink/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <span>{t.searchButton}</span>
              )}
            </button>
          </div>
        </form>

        {/* Results / empty / error states */}
        <div className="mt-3 max-h-60 overflow-y-auto">
          {searching && (
            <div className="flex items-center justify-center gap-2 py-5 text-xs font-medium text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-terracotta" aria-hidden />
              <span>{t.searching}</span>
            </div>
          )}

          {!searching && error && (
            <p
              role="alert"
              className="rounded-2xl border border-amber/25 bg-amber/10 px-3.5 py-2.5 text-xs font-medium text-amber-deep"
            >
              {error}
            </p>
          )}

          {!searching && !error && hasSearched && results.length === 0 && (
            <p className="rounded-2xl border border-warm-border bg-linen px-3.5 py-3 text-center text-xs text-muted">
              {t.noResults}
            </p>
          )}

          {!searching && results.length > 0 && (
            <ul
              className="space-y-1.5"
              role="listbox"
              aria-label={t.title}
            >
              {results.map((loc) => (
                <li key={`${loc.lat},${loc.lng},${loc.label}`}>
                  <button
                    type="button"
                    onClick={() => handleSelect(loc)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-warm-border bg-linen/70 px-3.5 py-2.5 text-left transition hover:border-terracotta/40 hover:bg-sand/70 active:scale-[0.99]"
                  >
                    <MapPin
                      className="h-4 w-4 shrink-0 text-terracotta"
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {loc.label}
                      </p>
                      {(loc.admin1 || loc.country) && (
                        <p className="truncate text-xs text-muted">
                          {[loc.admin1, loc.country].filter(Boolean).join(", ")}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
