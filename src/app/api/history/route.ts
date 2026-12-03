import { NextRequest, NextResponse } from "next/server";
import { count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import {
  activityHistory,
  children,
  preferenceSummaries,
  recommendationSessions,
  type Child,
} from "@/db/schema";
import { seedDatabase } from "@/db/seed";

export const dynamic = "force-dynamic";

const historyQuerySchema = z.object({
  childId: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(100).default(30),
});

function parseOptionalInt(raw: string | null): number | undefined {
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

function safeParseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const params = request.nextUrl.searchParams;
    const validated = historyQuerySchema.safeParse({
      childId: parseOptionalInt(params.get("childId")),
      limit: parseOptionalInt(params.get("limit")) ?? 30,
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

    const db = getDb();
    const child = resolveChild(db, validated.data.childId);

    if (!child) {
      return NextResponse.json(
        { error: "Child profile not found" },
        { status: 404 }
      );
    }

    const history = db
      .select()
      .from(activityHistory)
      .where(eq(activityHistory.childId, child.id))
      .orderBy(desc(activityHistory.createdAt), desc(activityHistory.id))
      .limit(validated.data.limit)
      .all();

    const summaryRow = db
      .select()
      .from(preferenceSummaries)
      .where(eq(preferenceSummaries.childId, child.id))
      .get();

    const [{ value: sessionsCount }] = db
      .select({ value: count() })
      .from(recommendationSessions)
      .where(eq(recommendationSessions.childId, child.id))
      .all();

    return NextResponse.json(
      {
        childId: child.id,
        history,
        preferenceSummary: summaryRow
          ? {
              summaryText: summaryRow.summaryText,
              topTags: safeParseJsonArray(summaryRow.topTagsJson),
              avoidTags: safeParseJsonArray(summaryRow.avoidTagsJson),
              ratedCount: summaryRow.ratedCount,
              updatedAt: summaryRow.updatedAt,
            }
          : null,
        sessionsCount,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/history]", error);
    return NextResponse.json(
      { error: "Failed to load activity history" },
      { status: 500 }
    );
  }
}
