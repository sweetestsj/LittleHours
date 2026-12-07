import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { reverseGeocode } from "@/lib/geocode";

export const dynamic = "force-dynamic";

const reverseQuerySchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  locale: z.enum(["en", "ko"]).default("en"),
});

function parseNumberParam(raw: string | null): number {
  if (raw === null || raw.trim() === "") return Number.NaN;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    const rawLocale = params.get("locale");

    const validated = reverseQuerySchema.safeParse({
      lat: parseNumberParam(params.get("lat")),
      lng: parseNumberParam(params.get("lng")),
      locale: rawLocale === null || rawLocale.trim() === "" ? "en" : rawLocale.trim(),
    });

    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid query parameters",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    const label = await reverseGeocode(validated.data.lat, validated.data.lng, {
      locale: validated.data.locale,
    });

    return NextResponse.json({ label }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/location/reverse]", error);
    return NextResponse.json(
      { error: "Failed to reverse geocode location" },
      { status: 500 }
    );
  }
}
