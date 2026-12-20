"use client";

import { Suspense, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { withBasePath } from "@/lib/base-path";

function getSafeNextPath(raw: string | null): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.startsWith("/unlock")
  ) {
    return "/";
  }
  return trimmed;
}

function UnlockForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeNext = getSafeNextPath(searchParams.get("next"));

  const [passcode, setPasscode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = passcode.trim();
    if (!trimmed) {
      setErrorMessage("Please enter the family passcode.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(withBasePath("/api/auth/unlock"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ passcode: trimmed }),
      });

      if (response.ok) {
        router.replace(safeNext);
        router.refresh();
        return;
      }

      if (response.status === 429) {
        setErrorMessage("Too many attempts. Please wait a few minutes.");
      } else if (response.status === 401) {
        setErrorMessage("Incorrect passcode. Please try again.");
      } else {
        let serverError: string | null = null;
        try {
          const data = (await response.json()) as { error?: string };
          if (typeof data.error === "string" && data.error.trim().length > 0) {
            serverError = data.error;
          }
        } catch {
          // Ignore JSON parse errors on unexpected responses
        }
        setErrorMessage(
          serverError ?? "Unable to unlock right now. Please try again."
        );
      }
    } catch {
      setErrorMessage("Connection error. Please check your signal and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-linen text-ink safe-top safe-bottom">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
        <div className="rounded-3xl border border-warm-border bg-card p-6 shadow-[0_2px_12px_rgba(42,33,27,0.05)] sm:p-8">
          <header className="flex flex-col items-center text-center">
            <div className="relative mb-4 h-16 w-16 overflow-hidden rounded-2xl border border-warm-border bg-sand shadow-xs">
              <Image
                src={withBasePath("/icons/icon-192.png")}
                alt="LittleHours"
                width={64}
                height={64}
                priority
                className="h-full w-full object-cover"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-warm-border bg-sand px-3 py-1 text-xs font-medium text-muted">
              <Lock className="h-3.5 w-3.5 text-terracotta" aria-hidden="true" />
              <span>Family Access</span>
            </div>

            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-ink">
              LittleHours
            </h1>

            <p className="mt-2 text-[15px] font-medium text-ink">
              Enter family passcode
            </p>
            <p className="mt-0.5 text-sm text-muted">
              가족 비밀번호를 입력하세요
            </p>
          </header>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4" noValidate>
            <div>
              <label htmlFor="passcode" className="sr-only">
                Family passcode
              </label>
              <div className="relative">
                <input
                  id="passcode"
                  name="passcode"
                  type={showCode ? "text" : "password"}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  value={passcode}
                  onChange={(event) => {
                    setPasscode(event.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  disabled={isSubmitting}
                  placeholder="••••"
                  aria-invalid={errorMessage ? "true" : "false"}
                  aria-describedby={errorMessage ? "passcode-error" : undefined}
                  className="h-14 w-full rounded-2xl border border-warm-border bg-linen px-12 text-center text-2xl font-semibold tracking-[0.35em] text-ink placeholder:tracking-[0.35em] placeholder:text-muted/50 focus:border-terracotta focus:bg-card focus:outline-none focus:ring-2 focus:ring-terracotta/25 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowCode((prev) => !prev)}
                  aria-label={showCode ? "Hide passcode" : "Show passcode"}
                  aria-pressed={showCode}
                  className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-muted transition-colors hover:bg-sand hover:text-ink"
                >
                  {showCode ? (
                    <EyeOff className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage ? (
              <div
                id="passcode-error"
                role="alert"
                className="rounded-xl border border-terracotta/30 bg-terracotta/10 px-3.5 py-2.5 text-center text-sm font-medium text-terracotta-deep"
              >
                {errorMessage}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting || passcode.trim().length === 0}
              className="flex min-h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-terracotta px-5 py-3.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-terracotta-deep active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>Unlocking…</span>
                </>
              ) : (
                <span>Unlock · 입장하기</span>
              )}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

function UnlockFallback() {
  return (
    <div className="min-h-dvh bg-linen text-ink safe-top safe-bottom">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
        <div className="flex flex-col items-center rounded-3xl border border-warm-border bg-card p-8 text-center shadow-[0_2px_12px_rgba(42,33,27,0.05)]">
          <Loader2 className="h-6 w-6 animate-spin text-terracotta" aria-hidden="true" />
          <p className="mt-3 text-sm text-muted">Loading LittleHours…</p>
        </div>
      </main>
    </div>
  );
}

export default function UnlockPage() {
  return (
    <Suspense fallback={<UnlockFallback />}>
      <UnlockForm />
    </Suspense>
  );
}
