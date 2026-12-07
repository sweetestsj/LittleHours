import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchLocations } from "@/lib/geocode";

export const dynamic = "force-dynamic";

const searchQuerySchema = z.object({
  q: z.string().trim().min(1, "Query is required").max(120),
  locale: z.enum(["en", "ko"]).default("en"),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    const rawLocale = params.get("locale");

    const validated = searchQuerySchema.safeParse({
      q: params.get("q") ?? "",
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

    const results = await searchLocations(validated.data.q, {
      locale: validated.data.locale,
    });

    return NextResponse.json({ results }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/location/search]", error);
    return NextResponse.json(
      { error: "Failed to search locations" },
      { status: 500 }
    );
  }
}
