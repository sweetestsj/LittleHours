import Image from "next/image";
import { count, desc } from "drizzle-orm";
import {
  Baby,
  CheckCircle2,
  Clock,
  CloudSun,
  MapPin,
  Share,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { getDb } from "@/db";
import { activities, children, TIME_BUCKET_META, TIME_BUCKETS } from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";

export const dynamic = "force-dynamic";

const FEEDBACK_SCALE = [
  { score: 1, label: "Flop", colorClass: "bg-rate-1" },
  { score: 2, label: "Meh", colorClass: "bg-rate-2" },
  { score: 3, label: "Okay", colorClass: "bg-rate-3" },
  { score: 4, label: "Hit", colorClass: "bg-rate-4" },
  { score: 5, label: "Loved", colorClass: "bg-rate-5" },
] as const;

export default function HomePage() {
  const db = getDb();
  const existingChildren = db
    .select()
    .from(children)
    .orderBy(desc(children.isDefault), children.id)
    .limit(1)
    .all();

  if (existingChildren.length === 0) {
    seedDatabase(db);
  }

  const activeChild = db
    .select()
    .from(children)
    .orderBy(desc(children.isDefault), children.id)
    .limit(1)
    .get();

  const totalActivities =
    db.select({ value: count() }).from(activities).get()?.value ?? 0;

  const ageLabel = activeChild
    ? `${activeChild.name} · ${formatAgeLabel(calculateAgeInMonths(activeChild.birthdate))}`
    : "22 months";

  return (
    <div className="min-h-dvh bg-linen text-ink safe-top safe-bottom">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-8 pt-5 sm:px-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-2xl border border-warm-border bg-card shadow-[0_1px_3px_rgba(42,33,27,0.06)]">
              <Image
                src="/icons/icon-192.png"
                alt="LittleHours icon"
                width={44}
                height={44}
                className="h-full w-full object-cover"
                priority
              />
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-ink">
                LittleHours
              </h1>
              <p className="text-xs font-medium text-muted">
                Zero-screen ideas, right when you need them
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-warm-border bg-sand px-3 py-1 text-xs font-semibold text-sage">
            <span className="h-2 w-2 rounded-full bg-sage" aria-hidden="true" />
            Ready
          </span>
        </header>

        {/* Compact Context Strip */}
        <section
          aria-label="Current context"
          className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-warm-border bg-sand/75 p-2.5"
        >
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-medium text-ink shadow-[0_1px_2px_rgba(42,33,27,0.04)]">
            <Baby className="h-3.5 w-3.5 text-terracotta" aria-hidden="true" />
            <span>{ageLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-medium text-ink shadow-[0_1px_2px_rgba(42,33,27,0.04)]">
            <CloudSun className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
            <span>Weather (PR 2)</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-medium text-ink shadow-[0_1px_2px_rgba(42,33,27,0.04)]">
            <Clock className="h-3.5 w-3.5 text-sage" aria-hidden="true" />
            <span>Time of day</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-medium text-ink shadow-[0_1px_2px_rgba(42,33,27,0.04)]">
            <MapPin className="h-3.5 w-3.5 text-terracotta" aria-hidden="true" />
            <span>GPS (PR 2)</span>
          </span>
        </section>

        {/* 4 Time-Bucket Tabs Preview */}
        <nav aria-label="Activity duration" className="mt-5">
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
            How much time do you have?
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {TIME_BUCKETS.map((bucketId, index) => {
              const meta = TIME_BUCKET_META[bucketId];
              const isActive = index === 0;
              return (
                <button
                  key={bucketId}
                  type="button"
                  aria-pressed={isActive}
                  className={
                    isActive
                      ? "flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-2xl bg-terracotta px-3.5 py-2.5 text-white shadow-[0_2px_8px_rgba(200,98,59,0.24)] transition-colors"
                      : "flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-2xl border border-warm-border bg-card px-3.5 py-2.5 text-ink transition-colors hover:bg-sand/70"
                  }
                >
                  <span className="text-sm font-semibold">{meta.label}</span>
                  <span
                    className={
                      isActive
                        ? "text-[11px] text-white/85"
                        : "text-[11px] text-muted"
                    }
                  >
                    {meta.durationRange}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Foundation Status Card */}
        <main className="mt-6 flex flex-1 flex-col gap-4">
          <section className="rounded-3xl border border-warm-border bg-card p-5 shadow-[0_2px_10px_rgba(42,33,27,0.05)]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sage/12 text-sage">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  PWA Shell &amp; SQLite Ready
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Loaded <strong className="font-semibold text-ink">{totalActivities}</strong>{" "}
                  curated screen-free activities across all 4 time buckets for{" "}
                  <strong className="font-semibold text-ink">{ageLabel}</strong>.
                  Live weather, nearby places, and real-time polish arrive next in PR 2 &amp; PR 3.
                </p>
              </div>
            </div>

            {/* 5-Point Red -> Green Feedback Scale Preview */}
            <div className="mt-5 rounded-2xl border border-warm-border bg-linen p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  <Sparkles
                    className="h-3.5 w-3.5 text-amber"
                    aria-hidden="true"
                  />
                  How did it go?
                </span>
                <span className="text-xs text-muted">1-tap feedback</span>
              </div>

              <div
                className="mt-3 grid grid-cols-5 gap-2"
                role="group"
                aria-label="5-point activity feedback scale preview"
              >
                {FEEDBACK_SCALE.map((item) => (
                  <div
                    key={item.score}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <div
                      className={`flex h-11 w-full items-center justify-center rounded-xl text-sm font-bold text-white shadow-xs ${item.colorClass}`}
                    >
                      {item.score}
                    </div>
                    <span className="text-[11px] font-medium text-muted">
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Add to Home Screen Tip */}
          <aside className="rounded-2xl border border-warm-border bg-sand/70 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-card text-terracotta shadow-[0_1px_2px_rgba(42,33,27,0.05)]">
                <Smartphone className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-ink">
                  Install for one-handed access
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  On iPhone Safari, tap{" "}
                  <span className="inline-flex items-center gap-0.5 font-semibold text-ink">
                    <Share className="h-3 w-3" aria-hidden="true" />
                    Share
                  </span>{" "}
                  then <strong className="font-semibold text-ink">Add to Home Screen</strong>.
                  On Android Chrome, tap the menu and choose{" "}
                  <strong className="font-semibold text-ink">Install app</strong>.
                </p>
              </div>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}
