import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import { children, preferenceSummaries, type Child } from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import type { ChildProfileView } from "@/lib/types";

export const dynamic = "force-dynamic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const patchProfileSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(80).optional(),
  birthdate: z
    .string()
    .trim()
    .regex(ISO_DATE_RE, "Birthdate must be in YYYY-MM-DD format")
    .refine((value) => {
      try {
        calculateAgeInMonths(value);
        return true;
      } catch {
        return false;
      }
    }, "Birthdate must be a valid calendar date")
    .optional(),
  notes: z.string().trim().max(500).optional().nullable(),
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

function toChildProfileView(child: Child): ChildProfileView {
  const ageMonths = calculateAgeInMonths(child.birthdate);
  return {
    id: child.id,
    name: child.name,
    birthdate: child.birthdate,
    ageMonths,
    ageLabel: formatAgeLabel(ageMonths),
    notes: child.notes,
  };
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

export async function GET(): Promise<NextResponse> {
  try {
    const db = getDb();
    const child = resolveChild(db);

    if (!child) {
      return NextResponse.json(
        { error: "Child profile not found" },
        { status: 404 }
      );
    }

    const summaryRow = db
      .select()
      .from(preferenceSummaries)
      .where(eq(preferenceSummaries.childId, child.id))
      .get();

    return NextResponse.json(
      {
        child: toChildProfileView(child),
        preferenceSummary: summaryRow
          ? {
              summaryText: summaryRow.summaryText,
              topTags: safeParseJsonArray(summaryRow.topTagsJson),
              avoidTags: safeParseJsonArray(summaryRow.avoidTagsJson),
              ratedCount: summaryRow.ratedCount,
              updatedAt: summaryRow.updatedAt,
            }
          : null,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/profile]", error);
    return NextResponse.json(
      { error: "Failed to load child profile" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const body: unknown = await request.json().catch(() => null);
    const validated = patchProfileSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: "Invalid profile update payload",
          details: validated.error.flatten(),
        },
        { status: 400 }
      );
    }

    const db = getDb();
    const existing = resolveChild(db, validated.data.id);

    if (!existing) {
      return NextResponse.json(
        { error: "Child profile not found" },
        { status: 404 }
      );
    }

    const updated = db
      .update(children)
      .set({
        name: validated.data.name ?? existing.name,
        birthdate: validated.data.birthdate ?? existing.birthdate,
        notes:
          validated.data.notes !== undefined
            ? validated.data.notes || null
            : existing.notes,
        updatedAt: Date.now(),
      })
      .where(eq(children.id, existing.id))
      .returning()
      .get();

    return NextResponse.json(
      {
        child: toChildProfileView(updated),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[PATCH /api/profile]", error);
    return NextResponse.json(
      { error: "Failed to update child profile" },
      { status: 500 }
    );
  }
}
