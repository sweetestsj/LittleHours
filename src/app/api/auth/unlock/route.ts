import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  checkUnlockRateLimit,
  clearUnlockRateLimit,
  createSessionToken,
  getConfiguredPasscode,
  recordFailedUnlock,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  timingSafeEqualString,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

const UnlockBodySchema = z.object({
  passcode: z.string().min(1).max(128),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  return "local";
}

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }

  return request.nextUrl.protocol === "https:";
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const parsed = UnlockBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Passcode is required" },
      { status: 400 }
    );
  }

  const ip = getClientIp(request);
  const rateLimit = checkUnlockRateLimit(ip);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Too many unlock attempts. Please try again later.",
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const configuredPasscode = getConfiguredPasscode();
  if (
    configuredPasscode !== null &&
    !timingSafeEqualString(parsed.data.passcode.trim(), configuredPasscode)
  ) {
    recordFailedUnlock(ip);
    return NextResponse.json(
      { error: "Incorrect passcode" },
      { status: 401 }
    );
  }

  clearUnlockRateLimit(ip);

  const token = await createSessionToken(configuredPasscode ?? "");
  const response = NextResponse.json({ ok: true }, { status: 200 });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: isHttpsRequest(request),
  });

  return response;
}
