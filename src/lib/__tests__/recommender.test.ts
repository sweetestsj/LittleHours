import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDatabase } from "@/db";
import {
  activities,
  activityHistory,
  preferenceSummaries,
  TIME_BUCKETS,
} from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import {
  getLearningSignals,
  refreshPreferenceSummary,
  type LearningSignals,
} from "@/lib/learning";
import {
  parseRefinementConstraints,
  rankRecommendations,
} from "@/lib/recommender";
import type { LocalPlace, WeatherSnapshot } from "@/lib/types";

function makeWeather(overrides: Partial<WeatherSnapshot> = {}): WeatherSnapshot {
  return {
    temperatureF: 68,
    temperatureC: 20,
    apparentTemperatureF: 68,
    precipitationMm: 0,
    windSpeedMph: 5,
    weatherCode: 0,
    condition: "sunny",
    summary: "68°F · Clear",
    outdoorFriendly: true,
    advisory: null,
    fetchedAt: Date.now(),
    source: "open-meteo",
    ...overrides,
  };
}

function makeEmptyLearning(): LearningSignals {
  return {
    recentActivityIds: new Set(),
    recentPlaceCacheIds: new Set(),
    recentTitles: new Set(),
    activityRatingMap: new Map(),
    placeRatingMap: new Map(),
    boostedTags: [],
    avoidedTags: [],
    summaryText: null,
  };
}

function makeSamplePlaces(): LocalPlace[] {
  return [
    {
      id: 101,
      googlePlaceId: "place_walkable_playground",
      name: "Sunny Corner Playground",
      category: "playground",
      address: "100 Elm St",
      lat: 37.776,
      lng: -122.419,
      distanceMeters: 450,
      distanceLabel: "0.3 mi · 6 min walk",
      rating: 4.8,
      userRatingCount: 220,
      isOpenNow: true,
      openStatusLabel: "Open now",
      suggestedBucket: "one_hour",
      isOutdoor: true,
      source: "mock",
    },
    {
      id: 102,
      googlePlaceId: "place_walkable_library",
      name: "Neighborhood Branch Library",
      category: "library",
      address: "220 Oak Ave",
      lat: 37.777,
      lng: -122.418,
      distanceMeters: 700,
      distanceLabel: "0.4 mi · 9 min walk",
      rating: 4.9,
      userRatingCount: 340,
      isOpenNow: true,
      openStatusLabel: "Open now",
      suggestedBucket: "one_hour",
      isOutdoor: false,
      source: "mock",
    },
    {
      id: 103,
      googlePlaceId: "place_far_park",
      name: "Distant Lakeside Park",
      category: "park",
      address: "4500 Lake Blvd",
      lat: 37.82,
      lng: -122.46,
      distanceMeters: 6200,
      distanceLabel: "3.9 mi · 14 min drive",
      rating: 4.8,
      userRatingCount: 510,
      isOpenNow: true,
      openStatusLabel: "Open now",
      suggestedBucket: "two_hours",
      isOutdoor: true,
      source: "mock",
    },
    {
      id: 104,
      googlePlaceId: "place_far_museum",
      name: "City Children's Discovery Museum",
      category: "museum",
      address: "900 Bay Way",
      lat: 37.81,
      lng: -122.45,
      distanceMeters: 5400,
      distanceLabel: "3.4 mi · 12 min drive",
      rating: 4.9,
      userRatingCount: 980,
      isOpenNow: true,
      openStatusLabel: "Open now",
      suggestedBucket: "half_full_day",
      isOutdoor: false,
      source: "mock",
    },
    {
      id: 105,
      googlePlaceId: "place_closed_zoo",
      name: "Closed Safari Zoo",
      category: "aquarium_zoo",
      address: "7700 Zoo Rd",
      lat: 37.75,
      lng: -122.49,
      distanceMeters: 4800,
      distanceLabel: "3.0 mi · 11 min drive",
      rating: 4.9,
      userRatingCount: 1500,
      isOpenNow: false,
      openStatusLabel: "Closed now",
      suggestedBucket: "half_full_day",
      isOutdoor: true,
      source: "mock",
    },
  ];
}

describe("parseRefinementConstraints", () => {
  it('parses "he\'s cranky, no car, loves water"', () => {
    const parsed = parseRefinementConstraints("he's cranky, no car, loves water");

    expect(parsed.preferCalm).toBe(true);
    expect(parsed.noCar).toBe(true);
    expect(parsed.lowPrep).toBe(true);
    expect(parsed.indoorOnly).toBe(false);
    expect(parsed.outdoorOnly).toBe(false);
    expect(parsed.keywords).toContain("water");
  });

  it('parses "something quieter before nap"', () => {
    const parsed = parseRefinementConstraints("something quieter before nap");

    expect(parsed.preferCalm).toBe(true);
    expect(parsed.preferActive).toBe(false);
    expect(parsed.noCar).toBe(false);
    expect(parsed.keywords).toContain("calm-down");
  });

  it('parses Korean prompt "보채고 차 없고 물놀이 좋아해"', () => {
    const parsed = parseRefinementConstraints("보채고 차 없고 물놀이 좋아해");

    expect(parsed.preferCalm).toBe(true);
    expect(parsed.noCar).toBe(true);
    expect(parsed.indoorOnly).toBe(false);
    expect(parsed.keywords).toContain("water");
  });

  it("handles Korean indoor/low-prep/animal prompts without false keyword collisions", () => {
    const lowPrepAnimals = parseRefinementConstraints("준비 없이 간단하게 동물 놀이");
    expect(lowPrepAnimals.lowPrep).toBe(true);
    expect(lowPrepAnimals.indoorOnly).toBe(false);
    expect(lowPrepAnimals.keywords).toContain("animals");
    expect(lowPrepAnimals.keywords).not.toContain("water");

    const rainyIndoor = parseRefinementConstraints("비가 와서 실내에서 블록 놀이");
    expect(rainyIndoor.indoorOnly).toBe(true);
    expect(rainyIndoor.keywords).toContain("blocks");
  });

  it("handles empty or null prompts cleanly", () => {
    const parsed = parseRefinementConstraints(null);
    expect(parsed).toEqual({
      preferCalm: false,
      preferActive: false,
      indoorOnly: false,
      outdoorOnly: false,
      noCar: false,
      lowPrep: false,
      keywords: [],
    });
  });
});

describe("rankRecommendations (deterministic mode)", () => {
  it("populates all 4 time buckets with up to 4 items each", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        childNotes: "Loves water and trucks",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
      });

      expect(result.provider).toBe("fallback");
      for (const bucket of TIME_BUCKETS) {
        expect(result.buckets[bucket].length).toBeGreaterThan(0);
        expect(result.buckets[bucket].length).toBeLessThanOrEqual(4);
      }

      // Closed zoo should not appear in half_full_day top picks
      const halfDayIds = result.buckets.half_full_day.map((i) => i.id);
      expect(halfDayIds).not.toContain("place:place_closed_zoo");
    } finally {
      sqlite.close();
    }
  });

  it("down-ranks outdoor places in rainy weather and favors indoor options", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const rainyWeather = makeWeather({
        temperatureF: 54,
        precipitationMm: 4.5,
        weatherCode: 63,
        condition: "rainy",
        summary: "54°F · Rain",
        outdoorFriendly: false,
        advisory: "Best to stay indoors — heavy rain outside",
      });

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: rainyWeather,
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
      });

      const oneHourIds = result.buckets.one_hour.map((i) => i.id);
      const twoHourIds = result.buckets.two_hours.map((i) => i.id);

      // Walkable indoor library should beat outdoor playground in heavy rain
      expect(oneHourIds).toContain("place:place_walkable_library");
      expect(oneHourIds).not.toContain("place:place_walkable_playground");

      // Distant outdoor park should be dropped on a rainy day
      expect(twoHourIds).not.toContain("place:place_far_park");
    } finally {
      sqlite.close();
    }
  });

  it('penalizes far places when parent says "no car" and boosts water when parent mentions "water"', async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "afternoon",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        refinementPrompt: "he's cranky, no car, loves water",
      });

      // Far places (>1600m) must not appear in top picks
      const allSelectedIds = TIME_BUCKETS.flatMap((b) =>
        result.buckets[b].map((i) => i.id)
      );
      expect(allSelectedIds).not.toContain("place:place_far_park");
      expect(allSelectedIds).not.toContain("place:place_far_museum");

      // Top quick pick should be water-related (Sink Water Pouring Station)
      expect(result.buckets.quick[0].tags).toContain("water");
      expect(result.buckets.quick[0].title).toContain("Water");

      // one_hour top 2 should include a water-related activity (Sudsy Toy Truck Car Wash)
      expect(
        result.buckets.one_hour.slice(0, 2).some((item) => item.tags.includes("water"))
      ).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("rotates out previously shown IDs when excludeIds and refreshNonce are provided", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const firstPass = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
      });

      const firstQuickIds = firstPass.buckets.quick.map((item) => item.id);
      expect(firstQuickIds.length).toBe(4);

      const secondPass = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        excludeIds: firstQuickIds,
        refreshNonce: 1,
      });

      const secondQuickIds = secondPass.buckets.quick.map((item) => item.id);
      expect(secondQuickIds.length).toBe(4);
      // Fresh unseen candidates should rotate to the top ahead of excluded IDs
      const freshCount = secondQuickIds.filter(
        (id) => !firstQuickIds.includes(id)
      ).length;
      expect(freshCount).toBeGreaterThanOrEqual(2);
      expect(firstQuickIds).not.toContain(secondQuickIds[0]);
    } finally {
      sqlite.close();
    }
  });
});

describe("learning loop (getLearningSignals + refreshPreferenceSummary)", () => {
  it("penalizes recent repeats, down-ranks 1-star activities, boosts 5-star tags, and persists preference summary", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      const { seededChildId } = seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const sinkWater = allActivities.find(
        (a) => a.slug === "sink-water-pouring-station"
      )!;
      const sockToss = allActivities.find(
        (a) => a.slug === "laundry-basket-sock-toss"
      )!;
      const carWash = allActivities.find(
        (a) => a.slug === "car-wash-soapy-bin"
      )!;
      const tapeRoads = allActivities.find(
        (a) => a.slug === "painters-tape-truck-roads"
      )!;

      const now = Date.now();
      const fiveDaysAgo = now - 5 * 24 * 60 * 60 * 1000;
      const twoHoursAgo = now - 2 * 60 * 60 * 1000;

      // 1. Recent repeat (2 hours ago) -> should be penalized
      db.insert(activityHistory)
        .values({
          childId: seededChildId,
          sourceType: "generic",
          activityId: tapeRoads.id,
          title: tapeRoads.title,
          timeBucket: tapeRoads.timeBucket,
          rating: 3,
          completedAt: twoHoursAgo,
          createdAt: twoHoursAgo,
        })
        .run();

      // 2. 1-star activity (5 days ago) -> should be down-ranked & avoid its tags
      db.insert(activityHistory)
        .values({
          childId: seededChildId,
          sourceType: "generic",
          activityId: sockToss.id,
          title: sockToss.title,
          timeBucket: sockToss.timeBucket,
          rating: 1,
          note: "Too chaotic",
          completedAt: fiveDaysAgo,
          createdAt: fiveDaysAgo,
        })
        .run();

      // 3. 5-star water activity (5 days ago) -> should boost water & sensory tags
      db.insert(activityHistory)
        .values({
          childId: seededChildId,
          sourceType: "generic",
          activityId: carWash.id,
          title: carWash.title,
          timeBucket: carWash.timeBucket,
          rating: 5,
          note: "Played for an hour!",
          completedAt: fiveDaysAgo,
          createdAt: fiveDaysAgo,
        })
        .run();

      const summary = refreshPreferenceSummary(db, seededChildId);
      expect(summary.ratedCount).toBe(3);
      expect(summary.topTags).toContain("water");
      expect(summary.avoidTags.length).toBeGreaterThan(0);
      expect(summary.summaryText).toContain("Based on 3 rated outings");

      // Verify persisted in preference_summaries table
      const storedSummary = db
        .select()
        .from(preferenceSummaries)
        .where(eq(preferenceSummaries.childId, seededChildId))
        .get();
      expect(storedSummary).toBeDefined();
      expect(storedSummary?.summaryText).toBe(summary.summaryText);
      expect(storedSummary?.ratedCount).toBe(3);

      const learning = getLearningSignals(db, seededChildId, now);
      expect(learning.recentActivityIds.has(tapeRoads.id)).toBe(true);
      expect(learning.recentActivityIds.has(carWash.id)).toBe(false);
      expect(learning.activityRatingMap.get(sockToss.id)).toBe(1);
      expect(learning.activityRatingMap.get(carWash.id)).toBe(5);
      expect(learning.boostedTags).toContain("water");
      expect(learning.summaryText).toBe(summary.summaryText);

      // Rank with learning signals vs empty learning signals
      const baseline = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: [],
        learning: makeEmptyLearning(),
      });

      const personalized = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: [],
        learning,
      });

      const quickIds = personalized.buckets.quick.map((i) => i.activityId);
      // Recent repeat (tapeRoads) and 1-star (sockToss) should drop out of top 4
      expect(quickIds).not.toContain(tapeRoads.id);
      expect(quickIds).not.toContain(sockToss.id);

      // Water activity (sinkWater) should get boosted score compared to baseline
      const baseWater = baseline.buckets.quick.find(
        (i) => i.activityId === sinkWater.id
      );
      const personalizedWater = personalized.buckets.quick.find(
        (i) => i.activityId === sinkWater.id
      );
      expect(personalizedWater).toBeDefined();
      if (baseWater && personalizedWater) {
        expect(personalizedWater.score).toBeGreaterThan(baseWater.score);
      }
    } finally {
      sqlite.close();
    }
  });
});

describe("rankRecommendations (OpenAI-compatible LLM provider + fallback)", () => {
  it("applies LLM ordering and personalized whyItFits from valid structured JSON", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();
      const bookNest = allActivities.find(
        (a) => a.slug === "pre-nap-book-nest-wind-down"
      )!;
      const sinkWater = allActivities.find(
        (a) => a.slug === "sink-water-pouring-station"
      )!;

      const mockedFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    buckets: {
                      quick: [
                        {
                          id: `activity:${bookNest.id}`,
                          whyItFits:
                            "Perfect calm wind-down for Leo right before naptime.",
                        },
                        {
                          id: `activity:${sinkWater.id}`,
                          whyItFits:
                            "Gentle warm water pouring to soothe a cranky toddler.",
                        },
                      ],
                    },
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "midday",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        refinementPrompt: "something quieter before nap",
        llmConfig: {
          provider: "openai",
          apiKey: "test-key",
          model: "gpt-4o-mini",
          baseUrl: "https://api.example.com/v1",
        },
        fetchImpl: mockedFetch,
      });

      expect(mockedFetch).toHaveBeenCalledTimes(1);
      expect(result.provider).toBe("openai");
      expect(result.buckets.quick[0].id).toBe(`activity:${bookNest.id}`);
      expect(result.buckets.quick[0].whyItFits).toBe(
        "Perfect calm wind-down for Leo right before naptime."
      );
      expect(result.buckets.quick.length).toBe(4);
    } finally {
      sqlite.close();
    }
  });

  it("falls back cleanly to deterministic ranker when LLM returns invalid JSON", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const brokenFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "not valid json {{{",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "openai",
          apiKey: "test-key",
        },
        fetchImpl: brokenFetch,
      });

      expect(brokenFetch).toHaveBeenCalledTimes(1);
      expect(result.provider).toBe("fallback");
      expect(result.providerNote).toBe("openai request failed; using local ranker");
      for (const bucket of TIME_BUCKETS) {
        expect(result.buckets[bucket].length).toBeGreaterThan(0);
      }
    } finally {
      sqlite.close();
    }
  });
});

describe("rankRecommendations (Gemini auto-detection + Korean localization)", () => {
  it("auto-detects GEMINI_API_KEY, calls gemini-2.5-flash, and merges Korean title/description/whyItFits", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    const prevLlmProvider = process.env.LLM_PROVIDER;
    const prevLlmApiKey = process.env.LLM_API_KEY;
    const prevLlmModel = process.env.LLM_MODEL;

    try {
      process.env.GEMINI_API_KEY = "test-gemini-secret-key";
      delete process.env.GOOGLE_API_KEY;
      delete process.env.LLM_PROVIDER;
      delete process.env.LLM_API_KEY;
      delete process.env.LLM_MODEL;

      seedDatabase(db);
      const allActivities = db.select().from(activities).all();
      const sinkWater = allActivities.find(
        (a) => a.slug === "sink-water-pouring-station"
      )!;

      const mockedFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        buckets: {
                          quick: [
                            {
                              id: `activity:${sinkWater.id}`,
                              title: "싱크대 따뜻한 물 붓기 놀이",
                              description:
                                "계량컵과 작은 볼로 싱크대에서 안전하게 물을 옮겨 담으며 놀아요.",
                              whyItFits:
                                "강남구 집 안에서 보채는 레오가 차분하게 물놀이에 집중하기 딱 좋아요.",
                            },
                          ],
                        },
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "레오",
        weather: makeWeather(),
        timeOfDay: "afternoon",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        refinementPrompt: "보채고 차 없고 물놀이 좋아해",
        locale: "ko",
        locationLabel: "강남구, 서울",
        fetchImpl: mockedFetch,
      });

      expect(mockedFetch).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = mockedFetch.mock.calls[0];
      expect(String(calledUrl)).toContain(
        "/models/gemini-2.5-flash:generateContent?key=test-gemini-secret-key"
      );
      const requestBody = String(calledInit?.body ?? "");
      expect(requestBody).toContain("강남구, 서울");
      expect(requestBody).toContain("Locale: ko");

      expect(result.provider).toBe("gemini:gemini-2.5-flash");
      expect(result.providerNote).toBeNull();
      expect(result.buckets.quick[0].id).toBe(`activity:${sinkWater.id}`);
      expect(result.buckets.quick[0].title).toBe("싱크대 따뜻한 물 붓기 놀이");
      expect(result.buckets.quick[0].description).toBe(
        "계량컵과 작은 볼로 싱크대에서 안전하게 물을 옮겨 담으며 놀아요."
      );
      expect(result.buckets.quick[0].whyItFits).toBe(
        "강남구 집 안에서 보채는 레오가 차분하게 물놀이에 집중하기 딱 좋아요."
      );
    } finally {
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      if (prevGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
      else process.env.GOOGLE_API_KEY = prevGoogleKey;
      if (prevLlmProvider === undefined) delete process.env.LLM_PROVIDER;
      else process.env.LLM_PROVIDER = prevLlmProvider;
      if (prevLlmApiKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevLlmApiKey;
      if (prevLlmModel === undefined) delete process.env.LLM_MODEL;
      else process.env.LLM_MODEL = prevLlmModel;
      sqlite.close();
    }
  });
});
