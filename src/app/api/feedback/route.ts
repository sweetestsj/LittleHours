import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  activities,
  activityHistory,
  children,
  HISTORY_SOURCE_TYPES,
  placesCache,
  recommendationSessions,
  TIME_BUCKETS,
  type Child,
} from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { refreshPreferenceSummary } from "@/lib/learning";

export const dynamic = "force-dynamic";

const feedbackInputSchema = z.object({
  childId: z.number().int().positive().optional(),
  sessionId: z.number().int().positive().optional().nullable(),
  sourceType: z.enum(HISTORY_SOURCE_TYPES),
  activityId: z.number().int().positive().optional().nullable(),
  placeCacheId: z.number().int().positive().optional().nullable(),
  title: z.string().trim().min(1).max(200),
  timeBucket: z.enum(TIME_BUCKETS),
  rating: z.number().int().min(1).max(5),
  note: z.string().trim().max(500).optional().nullable(),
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
    const validated = feedbackInputSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid feedback payload",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const child = resolveChild(db, validated.data.childId);

    if (!child) {
      return NextResponse.json(
        { error: "Child profile not found" },
        { status: 404 }
      );
    }

    // Safely verify optional foreign keys so stale IDs don't cause 500 FK errors
    const validSessionId =
      validated.data.sessionId != null &&
      db
        .select({ id: recommendationSessions.id })
        .from(recommendationSessions)
        .where(eq(recommendationSessions.id, validated.data.sessionId))
        .get()
        ? validated.data.sessionId
        : null;

    const validActivityId =
      validated.data.activityId != null &&
      db
        .select({ id: activities.id })
        .from(activities)
        .where(eq(activities.id, validated.data.activityId))
        .get()
        ? validated.data.activityId
        : null;

    const validPlaceCacheId =
      validated.data.placeCacheId != null &&
      db
        .select({ id: placesCache.id })
        .from(placesCache)
        .where(eq(placesCache.id, validated.data.placeCacheId))
        .get()
        ? validated.data.placeCacheId
        : null;

    const now = Date.now();
    const entry = db
      .insert(activityHistory)
      .values({
        childId: child.id,
        sessionId: validSessionId,
        sourceType: validated.data.sourceType,
        activityId: validActivityId,
        placeCacheId: validPlaceCacheId,
        title: validated.data.title,
        timeBucket: validated.data.timeBucket,
        rating: validated.data.rating,
        note: validated.data.note?.trim() || null,
        completedAt: now,
        createdAt: now,
      })
      .returning()
      .get();

    const preferenceSummary = refreshPreferenceSummary(db, child.id);

    return NextResponse.json(
      {
        entry,
        preferenceSummary,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/feedback]", error);
    return NextResponse.json(
      { error: "Failed to save feedback" },
      { status: 500 }
    );
  }
}
