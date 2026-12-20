import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  getConfiguredPasscode,
  isPublicPath,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth";

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const passcode = getConfiguredPasscode();
  if (passcode === null) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (await verifySessionToken(token, passcode)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Passcode required" }, { status: 401 });
  }

  const unlockUrl = request.nextUrl.clone();
  unlockUrl.pathname = "/unlock";
  unlockUrl.search =
    pathname !== "/" ? `?next=${encodeURIComponent(pathname + search)}` : "";

  return NextResponse.redirect(unlockUrl, 307);
}

export const config = {
  matcher: ["/", "/((?!_next/static|_next/image|favicon.ico|icons/).*)"],
};
