import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import { activities, children, recommendationSessions, type Child } from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import { reverseGeocode } from "@/lib/geocode";
import { getLearningSignals } from "@/lib/learning";
import { getNearbyPlaces } from "@/lib/places";
import { rankRecommendations } from "@/lib/recommender";
import type {
  ChildProfileView,
  Locale,
  RecommendationResponse,
} from "@/lib/types";
import { fetchWeather, getTimeOfDay } from "@/lib/weather";

export const dynamic = "force-dynamic";

const DEFAULT_LAT = Number(process.env.DEFAULT_LAT ?? 37.7749);
const DEFAULT_LNG = Number(process.env.DEFAULT_LNG ?? -122.4194);
const DEFAULT_CITY = process.env.DEFAULT_CITY ?? "San Francisco";

const recommendationInputSchema = z.object({
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  city: z.string().trim().min(1).max(120).optional(),
  childId: z.number().int().positive().optional(),
  refinementPrompt: z.string().trim().max(500).optional().nullable(),
  locale: z.enum(["en", "ko"]).optional().default("en"),
  excludeIds: z.array(z.string().min(1).max(200)).max(60).optional(),
  excludeTitles: z.array(z.string().trim().min(1).max(200)).max(60).optional(),
  refreshNonce: z.number().int().min(0).optional(),
  forceRefresh: z.boolean().optional(),
});

function parseOptionalNumber(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function resolveChild(db: AppDatabase, childId?: number): Child | null {
  let allChildren = db.select().from(children).all();
  if (allChildren.length === 0) {
    seedDatabase(db);
    allChildren = db.select().from(children).all();
  }

  if (childId !== undefined) {
    return allChildren.find((c) => c.id === childId) ?? null;
  }

  return allChildren.find((c) => c.isDefault) ?? allChildren[0] ?? null;
}

async function handleRecommendations(
  parsedInput: z.infer<typeof recommendationInputSchema>
): Promise<NextResponse> {
  const db = getDb();
  const child = resolveChild(db, parsedInput.childId);

  if (!child) {
    return NextResponse.json(
      { error: "Child profile not found" },
      { status: 404 }
    );
  }

  const locale: Locale = parsedInput.locale ?? "en";
  const hasExplicitCoords =
    parsedInput.lat !== undefined && parsedInput.lng !== undefined;
  const lat =
    parsedInput.lat ?? (Number.isFinite(DEFAULT_LAT) ? DEFAULT_LAT : 37.7749);
  const lng =
    parsedInput.lng ?? (Number.isFinite(DEFAULT_LNG) ? DEFAULT_LNG : -122.4194);
  const rawCity = parsedInput.city?.trim();
  const needsReverseGeocode =
    hasExplicitCoords && (!rawCity || /^nearby$/i.test(rawCity));

  const weatherPromise = fetchWeather(lat, lng);

  let locationLabel: string;
  if (needsReverseGeocode) {
    const geocoded = await reverseGeocode(lat, lng, { locale }).catch(
      () => null
    );
    locationLabel = geocoded ?? (locale === "ko" ? "내 주변" : "Near you");
  } else if (rawCity) {
    locationLabel = rawCity;
  } else {
    locationLabel = DEFAULT_CITY;
  }

  const refinementPrompt = parsedInput.refinementPrompt?.trim() || null;

  const ageMonths = calculateAgeInMonths(child.birthdate);
  const childView: ChildProfileView = {
    id: child.id,
    name: child.name,
    birthdate: child.birthdate,
    ageMonths,
    ageLabel: formatAgeLabel(ageMonths),
    notes: child.notes,
  };

  const [weather, places] = await Promise.all([
    weatherPromise,
    getNearbyPlaces(db, lat, lng, {
      forceRefresh: parsedInput.forceRefresh,
      locationLabel,
    }),
  ]);

  const timeContext = getTimeOfDay();
  const activeActivities = db
    .select()
    .from(activities)
    .where(eq(activities.isActive, true))
    .all();

  const learning = getLearningSignals(db, child.id);

  const { buckets, provider, providerNote } = await rankRecommendations({
    childAgeMonths: ageMonths,
    childName: child.name,
    childNotes: child.notes,
    weather,
    timeOfDay: timeContext.timeOfDay,
    activities: activeActivities,
    places,
    learning,
    refinementPrompt,
    locale,
    locationLabel,
    excludeIds: parsedInput.excludeIds,
    excludeTitles: parsedInput.excludeTitles,
    refreshNonce: parsedInput.refreshNonce,
  });

  const now = Date.now();
  const insertedSession = db
    .insert(recommendationSessions)
    .values({
      childId: child.id,
      childAgeMonths: ageMonths,
      timeOfDay: timeContext.timeOfDay,
      lat,
      lng,
      weatherJson: JSON.stringify(weather),
      refinementPrompt,
      preferenceSummarySnapshot: learning.summaryText,
      provider,
      resultsJson: JSON.stringify(buckets),
      createdAt: now,
    })
    .returning({ id: recommendationSessions.id })
    .get();

  const responsePayload: RecommendationResponse = {
    sessionId: insertedSession.id,
    child: childView,
    context: {
      timeOfDay: timeContext.timeOfDay,
      timeOfDayLabel: timeContext.timeOfDayLabel,
      localTimeLabel: timeContext.localTimeLabel,
      lat,
      lng,
      locationLabel,
      weather,
    },
    locale,
    refinementPrompt,
    provider,
    providerNote,
    preferenceSummary: learning.summaryText,
    buckets,
  };

  return NextResponse.json(responsePayload, { status: 200 });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    const raw = {
      lat: parseOptionalNumber(params.get("lat")),
      lng: parseOptionalNumber(params.get("lng")),
      city: params.get("city")?.trim() || undefined,
      childId: parseOptionalNumber(params.get("childId")),
      refinementPrompt: params.get("prompt")?.trim() || undefined,
      locale: params.get("locale")?.trim() || undefined,
      refreshNonce: parseOptionalNumber(params.get("refreshNonce")),
      forceRefresh: params.get("forceRefresh") === "true" ? true : undefined,
    };

    const validated = recommendationInputSchema.safeParse(raw);
    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid query parameters",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    return await handleRecommendations(validated.data);
  } catch (error) {
    console.error("[GET /api/recommendations]", error);
    return NextResponse.json(
      { error: "Failed to generate recommendations" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body: unknown = await request.json().catch(() => ({}));
    const validated = recommendationInputSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    return await handleRecommendations(validated.data);
  } catch (error) {
    console.error("[POST /api/recommendations]", error);
    return NextResponse.json(
      { error: "Failed to generate recommendations" },
      { status: 500 }
    );
  }
}
