import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  calculateAgeInMonths,
  formatAgeLabel,
  getDefaultBirthdateForMonths,
} from "@/lib/age";
import { createDatabase, type DatabaseHandle } from "@/db";
import {
  TIME_BUCKETS,
  TIME_BUCKET_META,
  activities,
  activityHistory,
  children,
  placesCache,
  preferenceSummaries,
  recommendationSessions,
} from "@/db/schema";
import { SEED_ACTIVITIES, seedDatabase } from "@/db/seed";

describe("age utilities", () => {
  it("calculates exact 22 months and respects day-of-month boundary", () => {
    const ref = new Date(Date.UTC(2026, 4, 15)); // 2026-05-15

    expect(calculateAgeInMonths("2024-07-15", ref)).toBe(22);
    expect(calculateAgeInMonths("2024-07-16", ref)).toBe(21);
    expect(calculateAgeInMonths("2024-07-14", ref)).toBe(22);
  });

  it("handles leap year birthdates without timezone drift", () => {
    // Born on leap day 2024-02-29
    expect(
      calculateAgeInMonths("2024-02-29", new Date(Date.UTC(2025, 1, 28)))
    ).toBe(11);
    expect(
      calculateAgeInMonths("2024-02-29", new Date(Date.UTC(2025, 2, 1)))
    ).toBe(12);
    expect(
      calculateAgeInMonths("2024-02-29", new Date(Date.UTC(2026, 0, 29)))
    ).toBe(23);
  });

  it("clamps future birthdates to 0 and rejects malformed dates", () => {
    const ref = new Date(Date.UTC(2026, 4, 15));
    expect(calculateAgeInMonths("2026-08-01", ref)).toBe(0);
    expect(() => calculateAgeInMonths("05/15/2024", ref)).toThrow();
    expect(() => calculateAgeInMonths("2025-02-29", ref)).toThrow();
  });

  it("formats age labels cleanly", () => {
    expect(formatAgeLabel(0)).toBe("0 months");
    expect(formatAgeLabel(1)).toBe("1 month");
    expect(formatAgeLabel(22)).toBe("22 months");
    expect(formatAgeLabel(35)).toBe("35 months");
    expect(formatAgeLabel(36)).toBe("3 yrs");
    expect(formatAgeLabel(38)).toBe("3 yrs 2 mo");
    expect(formatAgeLabel(48)).toBe("4 yrs");
  });

  it("computes default birthdates with month-end clamping and round-trips", () => {
    expect(
      getDefaultBirthdateForMonths(1, new Date(Date.UTC(2025, 2, 31)))
    ).toBe("2025-02-28");
    expect(
      getDefaultBirthdateForMonths(1, new Date(Date.UTC(2024, 2, 31)))
    ).toBe("2024-02-29");

    const ref = new Date(Date.UTC(2026, 5, 10));
    const birthdate = getDefaultBirthdateForMonths(22, ref);
    expect(calculateAgeInMonths(birthdate, ref)).toBe(22);
  });
});

describe("SQLite + Drizzle schema & seed", () => {
  let handle: DatabaseHandle | null = null;

  afterEach(() => {
    if (handle) {
      handle.sqlite.close();
      handle = null;
    }
  });

  it("seeds default 22-month-old child and 32+ activities idempotently", () => {
    handle = createDatabase(":memory:");
    const first = seedDatabase(handle.db);
    const second = seedDatabase(handle.db);

    expect(first.childrenCount).toBe(1);
    expect(second.childrenCount).toBe(1);
    expect(first.seededChildId).toBe(second.seededChildId);

    expect(SEED_ACTIVITIES.length).toBeGreaterThanOrEqual(32);
    expect(first.activitiesCount).toBe(SEED_ACTIVITIES.length);
    expect(second.activitiesCount).toBe(SEED_ACTIVITIES.length);

    const [child] = handle.db
      .select()
      .from(children)
      .where(eq(children.id, first.seededChildId))
      .all();

    expect(child).toBeDefined();
    expect(child.name).toBe("Leo");
    expect(child.isDefault).toBe(true);
    expect(calculateAgeInMonths(child.birthdate)).toBe(22);
  });

  it("covers all 4 time buckets with valid JSON metadata for 22-month-olds", () => {
    handle = createDatabase(":memory:");
    seedDatabase(handle.db);

    const allActivities = handle.db.select().from(activities).all();

    for (const bucket of TIME_BUCKETS) {
      expect(TIME_BUCKET_META[bucket]).toBeDefined();
      const inBucket = allActivities.filter((a) => a.timeBucket === bucket);
      expect(inBucket.length).toBeGreaterThanOrEqual(8);

      const fits22Months = inBucket.filter(
        (a) => a.minAgeMonths <= 22 && a.maxAgeMonths >= 22
      );
      expect(fits22Months.length).toBeGreaterThanOrEqual(8);
    }

    for (const activity of allActivities) {
      expect(Array.isArray(JSON.parse(activity.materialsJson))).toBe(true);
      expect(Array.isArray(JSON.parse(activity.weatherFitJson))).toBe(true);
      expect(Array.isArray(JSON.parse(activity.tagsJson))).toBe(true);
      expect(activity.whyItFits.trim().length).toBeGreaterThan(10);
    }
  });

  it("supports placesCache, recommendationSessions, activityHistory, preferenceSummaries, and foreign keys", () => {
    handle = createDatabase(":memory:");
    const { seededChildId } = seedDatabase(handle.db);
    const [firstActivity] = handle.db.select().from(activities).limit(1).all();
    const now = Date.now();

    // 1. placesCache
    const place = handle.db
      .insert(placesCache)
      .values({
        areaKey: "37.77,-122.42",
        category: "playground",
        googlePlaceId: "ChIJ_test_playground_1",
        name: "Koret Children's Quarter",
        address: "320 Bowling Green Dr, San Francisco, CA",
        lat: 37.7676,
        lng: -122.4581,
        rating: 4.7,
        userRatingCount: 842,
        openingHoursJson: JSON.stringify(["Mon-Sun: 8:00 AM – 8:00 PM"]),
        isOpenNow: true,
        distanceMeters: 1250,
        rawPayloadJson: JSON.stringify({ id: "ChIJ_test_playground_1" }),
        fetchedAt: now,
        expiresAt: now + 86_400_000,
      })
      .returning()
      .get();

    expect(place.id).toBeGreaterThan(0);
    expect(place.isOpenNow).toBe(true);

    // 2. recommendationSessions
    const session = handle.db
      .insert(recommendationSessions)
      .values({
        childId: seededChildId,
        childAgeMonths: 22,
        timeOfDay: "morning",
        lat: 37.7749,
        lng: -122.4194,
        weatherJson: JSON.stringify({ condition: "mild", tempF: 64 }),
        refinementPrompt: "Something low-mess before nap",
        preferenceSummarySnapshot: "Loves water play and trucks",
        provider: "fallback",
        resultsJson: JSON.stringify({ quick: [firstActivity.slug] }),
      })
      .returning()
      .get();

    expect(session.id).toBeGreaterThan(0);
    expect(session.childId).toBe(seededChildId);

    // 3. activityHistory with 1–5 rating + note
    const historyRow = handle.db
      .insert(activityHistory)
      .values({
        childId: seededChildId,
        sessionId: session.id,
        sourceType: "generic",
        activityId: firstActivity.id,
        placeCacheId: place.id,
        title: firstActivity.title,
        timeBucket: firstActivity.timeBucket,
        rating: 5,
        note: "Stayed focused for 25 minutes pouring water!",
        completedAt: now,
      })
      .returning()
      .get();

    expect(historyRow.rating).toBe(5);
    expect(historyRow.note).toContain("25 minutes");

    // 4. preferenceSummaries
    const summary = handle.db
      .insert(preferenceSummaries)
      .values({
        childId: seededChildId,
        summaryText: "Loves water play and trucks; prefers low-prep mornings.",
        topTagsJson: JSON.stringify(["water", "trucks"]),
        avoidTagsJson: JSON.stringify(["loud-crowds"]),
        ratedCount: 1,
      })
      .returning()
      .get();

    expect(summary.childId).toBe(seededChildId);
    expect(summary.ratedCount).toBe(1);

    // 5. Foreign key constraint check: invalid childId must fail
    expect(() =>
      handle!.db
        .insert(recommendationSessions)
        .values({
          childId: 999_999,
          childAgeMonths: 22,
          timeOfDay: "afternoon",
          resultsJson: "{}",
        })
        .run()
    ).toThrow();

    // 6. ON DELETE SET NULL check: deleting session sets history.sessionId to null
    handle.db
      .delete(recommendationSessions)
      .where(eq(recommendationSessions.id, session.id))
      .run();

    const [updatedHistory] = handle.db
      .select()
      .from(activityHistory)
      .where(eq(activityHistory.id, historyRow.id))
      .all();
    expect(updatedHistory.sessionId).toBeNull();

    // 7. ON DELETE CASCADE check: deleting child removes history and preference summary
    handle.db.delete(children).where(eq(children.id, seededChildId)).run();

    expect(handle.db.select().from(activityHistory).all()).toHaveLength(0);
    expect(handle.db.select().from(preferenceSummaries).all()).toHaveLength(0);
  });
});
