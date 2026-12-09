export const SESSION_COOKIE_NAME = "littlehours_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const DEFAULT_PASSCODE = "0208";

const DISABLED_VALUES = new Set(["off", "false", "none"]);

const PUBLIC_EXACT_PATHS = new Set([
  "/unlock",
  "/api/auth/unlock",
  "/api/auth/logout",
  "/api/health",
  "/manifest.webmanifest",
  "/sw.js",
  "/offline",
  "/favicon.ico",
]);

const PUBLIC_PREFIXES = ["/icons/", "/_next/"];

const RATE_LIMIT_MAX_ATTEMPTS = 10;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const failedAttemptsByIp = new Map<string, number[]>();

const textEncoder = new TextEncoder();

export function getConfiguredPasscode(
  env: Partial<NodeJS.ProcessEnv> = process.env
): string | null {
  const raw = env.APP_PASSCODE;
  if (raw === undefined) {
    return DEFAULT_PASSCODE;
  }

  const trimmed = raw.trim();
  if (trimmed === "") {
    return DEFAULT_PASSCODE;
  }

  if (DISABLED_VALUES.has(trimmed.toLowerCase())) {
    return null;
  }

  return trimmed;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);

  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }

  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

async function signPayload(
  payload: string,
  passcode: string,
  secretOverride?: string
): Promise<string> {
  const secret = secretOverride ?? process.env.APP_AUTH_SECRET ?? "";
  const keyMaterial = `${secret}:${passcode}:littlehours-v1`;

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncoder.encode(keyMaterial),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    textEncoder.encode(payload)
  );

  return bytesToHex(new Uint8Array(signature));
}

export async function createSessionToken(
  passcode: string,
  nowMs: number = Date.now(),
  secretOverride?: string
): Promise<string> {
  const expiresAtSec = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = String(expiresAtSec);
  const hexSignature = await signPayload(payload, passcode, secretOverride);
  return `${payload}.${hexSignature}`;
}

export async function verifySessionToken(
  token: string | null | undefined,
  passcode: string,
  nowMs: number = Date.now(),
  secretOverride?: string
): Promise<boolean> {
  if (!token || typeof token !== "string") {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [expiresStr, sigHex] = parts;
  if (!/^\d+$/.test(expiresStr) || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return false;
  }

  const expiresAtSec = Number(expiresStr);
  if (
    !Number.isSafeInteger(expiresAtSec) ||
    expiresAtSec <= Math.floor(nowMs / 1000)
  ) {
    return false;
  }

  const expectedHex = await signPayload(expiresStr, passcode, secretOverride);
  return timingSafeEqualString(sigHex.toLowerCase(), expectedHex);
}

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }

  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (typeof raw !== "string") {
    return "/";
  }

  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/";
  }

  return raw;
}

function getActiveAttempts(ip: string, nowMs: number): number[] {
  const existing = failedAttemptsByIp.get(ip);
  if (!existing || existing.length === 0) {
    return [];
  }

  const active = existing.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
  if (active.length === 0) {
    failedAttemptsByIp.delete(ip);
  } else if (active.length !== existing.length) {
    failedAttemptsByIp.set(ip, active);
  }

  return active;
}

export function checkUnlockRateLimit(
  ip: string,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterSeconds: number } {
  const active = getActiveAttempts(ip, nowMs);
  if (active.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = active[0];
    const remainingMs = oldest + RATE_LIMIT_WINDOW_MS - nowMs;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordFailedUnlock(
  ip: string,
  nowMs: number = Date.now()
): void {
  const active = getActiveAttempts(ip, nowMs);
  active.push(nowMs);
  failedAttemptsByIp.set(ip, active);
}

export function clearUnlockRateLimit(ip: string): void {
  failedAttemptsByIp.delete(ip);
}

export function clearAllUnlockRateLimits(): void {
  failedAttemptsByIp.clear();
}
