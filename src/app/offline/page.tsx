"use client";

import { useRouter } from "next/navigation";
import { Droplets, Drum, RefreshCw, Sofa, WifiOff } from "lucide-react";

const OFFLINE_IDEAS = [
  {
    title: "Sink Water Pouring",
    duration: "15–25 min",
    icon: Droplets,
    accentClass: "bg-sage/12 text-sage",
    description:
      "Pull a sturdy step stool to the kitchen sink, turn on a gentle warm trickle, and hand over two plastic cups, a ladle, and a colander.",
  },
  {
    title: "Couch Cushion Obstacle Course",
    duration: "20–30 min",
    icon: Sofa,
    accentClass: "bg-terracotta/12 text-terracotta",
    description:
      "Line up sofa cushions and pillows across the living room floor as stepping stones. Take turns hopping from island to island without touching the rug.",
  },
  {
    title: "Kitchen Pots Band",
    duration: "15–20 min",
    icon: Drum,
    accentClass: "bg-amber/15 text-amber-deep",
    description:
      "Flip two metal pots and a plastic bowl upside down with a wooden spoon. Tap out slow-fast, loud-quiet echo patterns together.",
  },
] as const;

export default function OfflinePage() {
  const router = useRouter();

  const handleReconnect = () => {
    if (typeof window === "undefined") return;
    if (window.location.pathname.endsWith("/offline")) {
      router.push("/");
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="min-h-dvh bg-linen text-ink safe-top safe-bottom">
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 py-8">
        <header className="flex flex-col gap-3">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-warm-border bg-sand px-3.5 py-1.5 text-xs font-medium text-muted">
            <WifiOff className="h-3.5 w-3.5 text-terracotta" aria-hidden="true" />
            <span>You&apos;re offline right now</span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            No signal? Still got you.
          </h1>
          <p className="text-[15px] leading-relaxed text-muted">
            Here are three timeless, zero-prep screen-free ideas you can start
            in the next thirty seconds while we wait for your connection.
          </p>
        </header>

        <section aria-label="Offline toddler activity ideas" className="flex flex-col gap-3.5">
          {OFFLINE_IDEAS.map((idea) => {
            const Icon = idea.icon;
            return (
              <article
                key={idea.title}
                className="rounded-2xl border border-warm-border bg-card p-4 shadow-[0_1px_3px_rgba(42,33,27,0.04)]"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${idea.accentClass}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-lg font-semibold text-ink">
                        {idea.title}
                      </h2>
                      <span className="shrink-0 rounded-full bg-sand px-2.5 py-0.5 text-xs font-medium text-muted">
                        {idea.duration}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">
                      {idea.description}
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        <div className="pt-1">
          <button
            type="button"
            onClick={handleReconnect}
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-3.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-terracotta-deep active:scale-[0.99]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Try Reconnecting</span>
          </button>
        </div>
      </main>
    </div>
  );
}
