import { beforeEach, describe, expect, it } from "vitest";
import {
  checkUnlockRateLimit,
  clearAllUnlockRateLimits,
  clearUnlockRateLimit,
  createSessionToken,
  DEFAULT_PASSCODE,
  getConfiguredPasscode,
  isPublicPath,
  recordFailedUnlock,
  sanitizeNextPath,
  SESSION_TTL_SECONDS,
  timingSafeEqualString,
  verifySessionToken,
} from "@/lib/auth";

describe("getConfiguredPasscode", () => {
  it("defaults to 0208 when APP_PASSCODE is unset or blank", () => {
    expect(getConfiguredPasscode({})).toBe(DEFAULT_PASSCODE);
    expect(getConfiguredPasscode({ APP_PASSCODE: "" })).toBe(DEFAULT_PASSCODE);
    expect(getConfiguredPasscode({ APP_PASSCODE: "   " })).toBe(
      DEFAULT_PASSCODE
    );
  });

  it("returns trimmed custom passcode when set", () => {
    expect(getConfiguredPasscode({ APP_PASSCODE: "9876" })).toBe("9876");
    expect(getConfiguredPasscode({ APP_PASSCODE: "  family-42  " })).toBe(
      "family-42"
    );
  });

  it("disables auth when set to off, false, or none (case-insensitive)", () => {
    expect(getConfiguredPasscode({ APP_PASSCODE: "off" })).toBeNull();
    expect(getConfiguredPasscode({ APP_PASSCODE: "OFF" })).toBeNull();
    expect(getConfiguredPasscode({ APP_PASSCODE: " False " })).toBeNull();
    expect(getConfiguredPasscode({ APP_PASSCODE: "NONE" })).toBeNull();
  });
});

describe("timingSafeEqualString", () => {
  it("matches identical strings and rejects differences", () => {
    expect(timingSafeEqualString("0208", "0208")).toBe(true);
    expect(timingSafeEqualString("0208", "0209")).toBe(false);
    expect(timingSafeEqualString("0208", "02080")).toBe(false);
    expect(timingSafeEqualString("", "")).toBe(true);
  });
});

describe("createSessionToken & verifySessionToken", () => {
  const baseTimeMs = 1_750_000_000_000;

  it("creates and verifies a valid session token", async () => {
    const token = await createSessionToken("0208", baseTimeMs, "test-secret");
    expect(token).toMatch(/^\d+\.[0-9a-f]{64}$/);

    const valid = await verifySessionToken(
      token,
      "0208",
      baseTimeMs + 60_000,
      "test-secret"
    );
    expect(valid).toBe(true);
  });

  it("rejects tampered tokens", async () => {
    const token = await createSessionToken("0208", baseTimeMs, "test-secret");
    const [exp, sig] = token.split(".");
    const tamperedSig = `${sig[0] === "a" ? "b" : "a"}${sig.slice(1)}`;

    expect(
      await verifySessionToken(
        `${exp}.${tamperedSig}`,
        "0208",
        baseTimeMs,
        "test-secret"
      )
    ).toBe(false);

    expect(
      await verifySessionToken(
        `${Number(exp) + 100}.${sig}`,
        "0208",
        baseTimeMs,
        "test-secret"
      )
    ).toBe(false);

    expect(await verifySessionToken("not-a-token", "0208", baseTimeMs)).toBe(
      false
    );
    expect(await verifySessionToken(null, "0208", baseTimeMs)).toBe(false);
    expect(await verifySessionToken(undefined, "0208", baseTimeMs)).toBe(false);
  });

  it("rejects expired tokens", async () => {
    const token = await createSessionToken("0208", baseTimeMs, "test-secret");
    const expiredMs = baseTimeMs + SESSION_TTL_SECONDS * 1000;

    expect(
      await verifySessionToken(token, "0208", expiredMs, "test-secret")
    ).toBe(false);
  });

  it("invalidates existing tokens when the configured passcode changes", async () => {
    const token = await createSessionToken("0208", baseTimeMs, "test-secret");
    expect(
      await verifySessionToken(token, "9999", baseTimeMs + 1000, "test-secret")
    ).toBe(false);
  });
});

describe("isPublicPath", () => {
  it("allows public auth, health, PWA, and static asset paths", () => {
    expect(isPublicPath("/unlock")).toBe(true);
    expect(isPublicPath("/api/auth/unlock")).toBe(true);
    expect(isPublicPath("/api/auth/logout")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/manifest.webmanifest")).toBe(true);
    expect(isPublicPath("/sw.js")).toBe(true);
    expect(isPublicPath("/offline")).toBe(true);
    expect(isPublicPath("/favicon.ico")).toBe(true);
    expect(isPublicPath("/icons/icon-192.png")).toBe(true);
    expect(isPublicPath("/_next/static/chunk.js")).toBe(true);
  });

  it("protects app pages and other API routes", () => {
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/history")).toBe(false);
    expect(isPublicPath("/profile")).toBe(false);
    expect(isPublicPath("/api/recommendations")).toBe(false);
    expect(isPublicPath("/api/profile")).toBe(false);
  });
});

describe("sanitizeNextPath", () => {
  it("keeps safe relative paths", () => {
    expect(sanitizeNextPath("/")).toBe("/");
    expect(sanitizeNextPath("/history")).toBe("/history");
    expect(sanitizeNextPath("/history?filter=recent")).toBe(
      "/history?filter=recent"
    );
  });

  it("blocks protocol-relative, external, backslash, and empty redirects", () => {
    expect(sanitizeNextPath("//evil.com")).toBe("/");
    expect(sanitizeNextPath("//evil.com/path")).toBe("/");
    expect(sanitizeNextPath("https://evil.com")).toBe("/");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("evil.com")).toBe("/");
    expect(sanitizeNextPath("")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath(undefined)).toBe("/");
  });
});

describe("unlock IP rate limiter", () => {
  beforeEach(() => {
    clearAllUnlockRateLimits();
  });

  it("blocks after 10 failed attempts within 15 minutes and resets after window", () => {
    const startMs = 1_750_000_000_000;
    const ip = "203.0.113.10";

    for (let i = 0; i < 9; i += 1) {
      recordFailedUnlock(ip, startMs + i * 1000);
      expect(checkUnlockRateLimit(ip, startMs + i * 1000)).toEqual({
        allowed: true,
        retryAfterSeconds: 0,
      });
    }

    recordFailedUnlock(ip, startMs + 9_000);
    const blocked = checkUnlockRateLimit(ip, startMs + 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Other IPs are unaffected
    expect(checkUnlockRateLimit("203.0.113.11", startMs + 10_000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });

    // After 15 minutes from the oldest attempt, the window resets
    const afterWindowMs = startMs + 15 * 60 * 1000 + 1;
    expect(checkUnlockRateLimit(ip, afterWindowMs)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });

  it("clears rate limit state for an IP on successful unlock", () => {
    const startMs = 1_750_000_000_000;
    const ip = "198.51.100.5";

    for (let i = 0; i < 10; i += 1) {
      recordFailedUnlock(ip, startMs + i * 100);
    }
    expect(checkUnlockRateLimit(ip, startMs + 1000).allowed).toBe(false);

    clearUnlockRateLimit(ip);
    expect(checkUnlockRateLimit(ip, startMs + 1000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });
});
