import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  activities,
  children,
  recommendationSessions,
  type Child,
} from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import { getLearningSignals } from "@/lib/learning";
import { getNearbyPlaces } from "@/lib/places";
import { rankRecommendations } from "@/lib/recommender";
import type { ChildProfileView, RecommendationResponse } from "@/lib/types";
import { fetchWeather, getTimeOfDay } from "@/lib/weather";

export const dynamic = "force-dynamic";

const DEFAULT_LAT = Number(process.env.DEFAULT_LAT ?? 37.7749);
const DEFAULT_LNG = Number(process.env.DEFAULT_LNG ?? -122.4194);
const DEFAULT_CITY = process.env.DEFAULT_CITY ?? "San Francisco";

const refineInputSchema = z.object({
  sessionId: z.number().int().positive().optional(),
  childId: z.number().int().positive().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  city: z.string().trim().min(1).max(120).optional(),
  refinementPrompt: z.string().trim().max(500),
});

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

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body: unknown = await request.json().catch(() => null);
    const validated = refineInputSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid refinement request",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const { sessionId, city } = validated.data;
    const refinementPrompt = validated.data.refinementPrompt.trim() || null;

    let priorSession:
      | { childId: number; lat: number | null; lng: number | null }
      | undefined;

    if (sessionId !== undefined) {
      priorSession = db
        .select({
          childId: recommendationSessions.childId,
          lat: recommendationSessions.lat,
          lng: recommendationSessions.lng,
        })
        .from(recommendationSessions)
        .where(eq(recommendationSessions.id, sessionId))
        .get();
    }

    const targetChildId = validated.data.childId ?? priorSession?.childId;
    const child = resolveChild(db, targetChildId);

    if (!child) {
      return NextResponse.json(
        { error: "Child profile not found" },
        { status: 404 }
      );
    }

    const lat =
      validated.data.lat ??
      priorSession?.lat ??
      (Number.isFinite(DEFAULT_LAT) ? DEFAULT_LAT : 37.7749);
    const lng =
      validated.data.lng ??
      priorSession?.lng ??
      (Number.isFinite(DEFAULT_LNG) ? DEFAULT_LNG : -122.4194);
    const locationLabel =
      city ??
      (validated.data.lat !== undefined || priorSession?.lat != null
        ? "Near you"
        : DEFAULT_CITY);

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
      fetchWeather(lat, lng),
      getNearbyPlaces(db, lat, lng),
    ]);

    const timeContext = getTimeOfDay();
    const activeActivities = db
      .select()
      .from(activities)
      .where(eq(activities.isActive, true))
      .all();

    const learning = getLearningSignals(db, child.id);

    const { buckets, provider } = await rankRecommendations({
      childAgeMonths: ageMonths,
      childName: child.name,
      childNotes: child.notes,
      weather,
      timeOfDay: timeContext.timeOfDay,
      activities: activeActivities,
      places,
      learning,
      refinementPrompt,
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
      refinementPrompt,
      provider,
      preferenceSummary: learning.summaryText,
      buckets,
    };

    return NextResponse.json(responsePayload, { status: 200 });
  } catch (error) {
    console.error("[POST /api/recommendations/refine]", error);
    return NextResponse.json(
      { error: "Failed to refine recommendations" },
      { status: 500 }
    );
  }
}
