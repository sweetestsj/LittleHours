"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Baby,
  Calendar,
  Check,
  Download,
  MoreVertical,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
} from "lucide-react";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import type { ChildProfileView } from "@/lib/types";

export interface ProfileViewProps {
  onProfileUpdated?: (child: ChildProfileView) => void;
}

interface ProfileApiResponse {
  child: ChildProfileView;
  preferenceSummary: {
    summaryText: string;
    topTags: string[];
    avoidTags: string[];
    ratedCount: number;
    updatedAt: number;
  } | null;
}

interface PatchProfileResponse {
  child: ChildProfileView;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function ProfileSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading child profile">
      <div className="rounded-3xl border border-warm-border bg-card p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 animate-pulse rounded-2xl bg-sand" />
          <div className="space-y-2">
            <div className="h-5 w-36 animate-pulse rounded-full bg-sand" />
            <div className="h-3.5 w-48 animate-pulse rounded-full bg-sand" />
          </div>
        </div>
        <div className="mt-5 space-y-4">
          <div className="space-y-2">
            <div className="h-4 w-24 animate-pulse rounded-full bg-sand" />
            <div className="h-12 w-full animate-pulse rounded-2xl bg-sand" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-24 animate-pulse rounded-full bg-sand" />
            <div className="h-12 w-full animate-pulse rounded-2xl bg-sand" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-32 animate-pulse rounded-full bg-sand" />
            <div className="h-24 w-full animate-pulse rounded-2xl bg-sand" />
          </div>
          <div className="h-12 w-full animate-pulse rounded-2xl bg-sand" />
        </div>
      </div>
    </div>
  );
}

export function ProfileView({ onProfileUpdated }: ProfileViewProps) {
  const [childId, setChildId] = useState<number | undefined>(undefined);
  const [name, setName] = useState<string>("");
  const [birthdate, setBirthdate] = useState<string>("");
  const [notes, setNotes] = useState<string>("");

  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);

  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchProfile() {
      try {
        const res = await fetch("/api/profile", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Could not load child profile.");
        }

        const data = (await res.json()) as ProfileApiResponse;
        if (!controller.signal.aborted) {
          setChildId(data.child.id);
          setName(data.child.name);
          setBirthdate(data.child.birthdate);
          setNotes(data.child.notes ?? "");
          setLoadError(null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Something went wrong loading the profile."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void fetchProfile();
    return () => controller.abort();
  }, [retryCount]);

  function handleRetry() {
    setLoading(true);
    setLoadError(null);
    setRetryCount((c) => c + 1);
  }

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const computedAge = useMemo(() => {
    if (!birthdate.trim()) {
      return { valid: false as const, label: null };
    }
    try {
      const months = calculateAgeInMonths(birthdate);
      return { valid: true as const, label: formatAgeLabel(months) };
    } catch {
      return { valid: false as const, label: null };
    }
  }, [birthdate]);

  const maxBirthdate = useMemo(() => getTodayIsoDate(), []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSavedNotice(false);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setSaveError("Please enter your child's name.");
      return;
    }

    if (!computedAge.valid) {
      setSaveError("Please choose a valid birthdate (YYYY-MM-DD).");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: childId,
          name: trimmedName,
          birthdate,
          notes: notes.trim() ? notes.trim() : null,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Could not save profile changes.");
      }

      const data = (await res.json()) as PatchProfileResponse;
      setChildId(data.child.id);
      setName(data.child.name);
      setBirthdate(data.child.birthdate);
      setNotes(data.child.notes ?? "");
      setSavedNotice(true);

      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
      savedTimerRef.current = setTimeout(() => {
        setSavedNotice(false);
      }, 3500);

      onProfileUpdated?.(data.child);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Failed to save profile."
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <ProfileSkeleton />;
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-3xl border border-warm-border bg-card p-6 text-center shadow-xs"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-terracotta/12 text-terracotta">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-3 font-display text-lg font-semibold text-ink">
          Couldn&apos;t load profile
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{loadError}</p>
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

  return (
    <div className="space-y-5 pb-4">
      {/* Child Profile Form Card */}
      <section
        aria-labelledby="child-profile-heading"
        className="rounded-3xl border border-warm-border bg-card p-5 shadow-xs"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-terracotta/12 text-terracotta">
            <Baby className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="child-profile-heading"
              className="font-display text-lg font-semibold leading-tight text-ink"
            >
              Child Profile
            </h2>
            <p className="text-xs text-muted">
              Used to match developmental stage &amp; interests
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          {/* Name */}
          <div>
            <label
              htmlFor="child-name"
              className="mb-1.5 block text-sm font-semibold text-ink"
            >
              Name
            </label>
            <input
              id="child-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSavedNotice(false);
              }}
              maxLength={80}
              required
              autoComplete="off"
              placeholder="e.g., Leo"
              className="min-h-12 w-full rounded-2xl border border-warm-border bg-linen px-4 py-3 text-base text-ink placeholder:text-muted/70 transition focus:border-terracotta focus:bg-card focus:outline-none focus:ring-2 focus:ring-terracotta/20"
            />
          </div>

          {/* Birthdate + Live Age Badge */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="child-birthdate"
                className="flex items-center gap-1.5 text-sm font-semibold text-ink"
              >
                <Calendar className="h-4 w-4 text-muted" aria-hidden="true" />
                Birthdate
              </label>

              {computedAge.valid && computedAge.label ? (
                <span
                  aria-live="polite"
                  className="inline-flex items-center rounded-full bg-sage/14 px-3 py-0.5 text-xs font-semibold text-sage"
                >
                  {computedAge.label}
                </span>
              ) : birthdate ? (
                <span className="inline-flex items-center rounded-full bg-terracotta/12 px-2.5 py-0.5 text-xs font-medium text-terracotta">
                  Invalid date
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2.5">
              <input
                id="child-birthdate"
                type="date"
                value={birthdate}
                max={maxBirthdate}
                onChange={(e) => {
                  setBirthdate(e.target.value);
                  setSavedNotice(false);
                }}
                required
                className="min-h-12 w-full rounded-2xl border border-warm-border bg-linen px-4 py-3 text-base text-ink transition focus:border-terracotta focus:bg-card focus:outline-none focus:ring-2 focus:ring-terracotta/20"
              />
            </div>
          </div>

          {/* Notes / Interests */}
          <div>
            <label
              htmlFor="child-notes"
              className="mb-1.5 block text-sm font-semibold text-ink"
            >
              Notes &amp; Interests
            </label>
            <textarea
              id="child-notes"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setSavedNotice(false);
              }}
              placeholder="e.g., Loves water, trucks, and climbing; naps around 12:30pm"
              className="w-full resize-none rounded-2xl border border-warm-border bg-linen px-4 py-3 text-base leading-relaxed text-ink placeholder:text-muted/70 transition focus:border-terracotta focus:bg-card focus:outline-none focus:ring-2 focus:ring-terracotta/20"
            />
            <p className="mt-1 text-right text-xs text-muted">
              {notes.length}/500
            </p>
          </div>

          {saveError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-2xl border border-terracotta/30 bg-terracotta/10 px-3.5 py-2.5 text-sm text-terracotta"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{saveError}</span>
            </div>
          )}

          {/* Save Button + Inline Confirmation */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-3 text-base font-semibold text-white shadow-xs transition active:scale-[0.98] hover:bg-terracotta-deep disabled:opacity-60"
            >
              {saving ? (
                <>
                  <RefreshCw
                    className="h-4.5 w-4.5 animate-spin"
                    aria-hidden="true"
                  />
                  Saving…
                </>
              ) : (
                "Save Profile"
              )}
            </button>

            {savedNotice && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 rounded-2xl bg-sage/14 px-3.5 py-2.5 text-sm font-semibold text-sage"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Saved!
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Install as App (PWA) Helper Card */}
      <section
        aria-labelledby="install-pwa-heading"
        className="rounded-3xl border border-warm-border bg-sand/70 p-5"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-card text-sage shadow-2xs ring-1 ring-warm-border">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="install-pwa-heading"
              className="font-display text-base font-semibold leading-tight text-ink"
            >
              Install as App
            </h2>
            <p className="text-xs text-muted">
              Keep LittleHours one tap away on your home screen
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-warm-border bg-card p-3.5">
            <p className="text-xs font-bold tracking-wide text-terracotta uppercase">
              iOS Safari
            </p>
            <ol className="mt-2 space-y-1.5 text-sm leading-snug text-ink/90">
              <li className="flex items-center gap-2">
                <Share
                  className="h-4 w-4 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <span>
                  Tap <strong className="font-semibold">Share</strong> in the
                  bottom bar
                </span>
              </li>
              <li className="flex items-center gap-2">
                <PlusSquare
                  className="h-4 w-4 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <span>
                  Choose{" "}
                  <strong className="font-semibold">Add to Home Screen</strong>
                </span>
              </li>
            </ol>
          </div>

          <div className="rounded-2xl border border-warm-border bg-card p-3.5">
            <p className="text-xs font-bold tracking-wide text-sage uppercase">
              Android Chrome
            </p>
            <ol className="mt-2 space-y-1.5 text-sm leading-snug text-ink/90">
              <li className="flex items-center gap-2">
                <MoreVertical
                  className="h-4 w-4 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <span>
                  Tap <strong className="font-semibold">Menu</strong> in the top
                  corner
                </span>
              </li>
              <li className="flex items-center gap-2">
                <Download
                  className="h-4 w-4 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <span>
                  Tap <strong className="font-semibold">Install app</strong>
                </span>
              </li>
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
