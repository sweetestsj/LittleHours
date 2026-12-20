"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Baby,
  Calendar,
  Check,
  Download,
  RefreshCw,
  Share,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { calculateAgeInMonths } from "@/lib/age";
import { withBasePath } from "@/lib/base-path";
import { formatLocalizedAge, getDictionary } from "@/lib/i18n";
import type { ChildProfileView, Locale } from "@/lib/types";

export interface ProfileViewProps {
  onProfileUpdated?: (child: ChildProfileView) => void;
  locale?: Locale;
  provider?: string | null;
  providerNote?: string | null;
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

export function ProfileView({
  onProfileUpdated,
  locale = "en",
  provider = null,
  providerNote = null,
}: ProfileViewProps) {
  const dict = getDictionary(locale);
  const isGemini = Boolean(provider?.startsWith("gemini"));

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
        const res = await fetch(withBasePath("/api/profile"), {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            body?.error ||
              (locale === "ko"
                ? "아이 프로필을 불러오지 못했어요."
                : "Could not load child profile.")
          );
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
            : locale === "ko"
              ? "프로필을 불러오는 중 오류가 발생했어요."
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
  }, [retryCount, locale]);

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
      return {
        valid: true as const,
        label: formatLocalizedAge(months, locale),
      };
    } catch {
      return { valid: false as const, label: null };
    }
  }, [birthdate, locale]);

  const maxBirthdate = useMemo(() => getTodayIsoDate(), []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSavedNotice(false);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setSaveError(
        locale === "ko"
          ? "아이 이름을 입력해주세요."
          : "Please enter your child's name."
      );
      return;
    }

    if (!computedAge.valid) {
      setSaveError(
        locale === "ko"
          ? "올바른 생년월일(YYYY-MM-DD)을 선택해주세요."
          : "Please choose a valid birthdate (YYYY-MM-DD)."
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(withBasePath("/api/profile"), {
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
        throw new Error(
          body?.error ||
            (locale === "ko"
              ? "프로필 변경사항을 저장하지 못했어요."
              : "Could not save profile changes.")
        );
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
        err instanceof Error
          ? err.message
          : locale === "ko"
            ? "프로필 저장에 실패했어요."
            : "Failed to save profile."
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
          {locale === "ko"
            ? "프로필을 불러오지 못했어요"
            : "Couldn't load profile"}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{loadError}</p>
        <button
          type="button"
          onClick={handleRetry}
          className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] hover:bg-terracotta-deep"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {dict.profile.retry}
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
              {dict.profile.title}
            </h2>
            <p className="text-xs text-muted">{dict.profile.subtitle}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          {/* Name */}
          <div>
            <label
              htmlFor="child-name"
              className="mb-1.5 block text-sm font-semibold text-ink"
            >
              {dict.profile.nameLabel}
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
              placeholder={locale === "ko" ? "예: 서준" : "e.g., Leo"}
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
                {dict.profile.birthdateLabel}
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
                  {locale === "ko" ? "날짜 확인 필요" : "Invalid date"}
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
              {dict.profile.notesLabel}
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
              placeholder={dict.profile.notesPlaceholder}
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
                  {dict.profile.saving}
                </>
              ) : (
                dict.profile.save
              )}
            </button>

            {savedNotice && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 rounded-2xl bg-sage/14 px-3.5 py-2.5 text-sm font-semibold text-sage"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {dict.profile.saved}
              </span>
            )}
          </div>
        </form>
      </section>

      {/* AI Ranking Engine Status Card */}
      <section
        aria-labelledby="ai-engine-status-heading"
        className="rounded-3xl border border-warm-border bg-card p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <div
              className={
                isGemini
                  ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sage/14 text-sage"
                  : "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber/15 text-amber-deep"
              }
            >
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2
              id="ai-engine-status-heading"
              className="font-display text-base font-semibold leading-tight text-ink"
            >
              {dict.profile.aiStatusTitle}
            </h2>
          </div>

          <span
            className={
              isGemini
                ? "inline-flex items-center gap-1.5 rounded-full bg-sage/14 px-3 py-1 text-xs font-semibold text-sage"
                : "inline-flex items-center gap-1.5 rounded-full bg-amber/15 px-3 py-1 text-xs font-semibold text-amber-deep"
            }
          >
            <span
              className={
                isGemini
                  ? "h-1.5 w-1.5 rounded-full bg-sage"
                  : "h-1.5 w-1.5 rounded-full bg-amber-deep"
              }
              aria-hidden="true"
            />
            {isGemini ? dict.providerGemini : dict.providerLocal}
          </span>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-muted">
          {isGemini
            ? dict.profile.aiStatusGemini
            : providerNote || dict.profile.aiStatusLocal}
        </p>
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
              {dict.profile.installTitle}
            </h2>
            <p className="text-xs text-muted">
              {locale === "ko"
                ? "홈 화면에 추가해 앱처럼 바로 열어보세요"
                : "Keep LittleHours one tap away on your home screen"}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2.5 rounded-2xl border border-warm-border bg-card p-3.5">
            <Share
              className="mt-0.5 h-4 w-4 shrink-0 text-terracotta"
              aria-hidden="true"
            />
            <p className="text-sm leading-snug text-ink/90">
              {dict.profile.installIos}
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-warm-border bg-card p-3.5">
            <Download
              className="mt-0.5 h-4 w-4 shrink-0 text-sage"
              aria-hidden="true"
            />
            <p className="text-sm leading-snug text-ink/90">
              {dict.profile.installAndroid}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
