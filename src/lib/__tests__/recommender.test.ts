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
  buildPlaceLinks,
  clearGeminiModelCache,
  matchVerifiedWebsiteUrl,
  parseLlmBucketsJson,
  parseRefinementConstraints,
  rankRecommendations,
  sanitizeExternalUrl,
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
      distanceLabel: "~5 min walk",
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
      distanceLabel: "~10 min walk",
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
      distanceLabel: "~10 min drive",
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
      distanceLabel: "~10 min drive",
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
      distanceLabel: "~5–10 min drive",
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

      // one_hour prioritizes walkable places first, and its top at-home activity is water-related (Sudsy Toy Truck Car Wash)
      const oneHourAtHome = result.buckets.one_hour.filter(
        (item) => item.sourceType !== "place"
      );
      expect(oneHourAtHome.length).toBeGreaterThan(0);
      expect(oneHourAtHome[0]!.tags).toContain("water");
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

  it("prioritizes 3 real POIs first per bucket with 1 at-home fallback, omits redundant street address from description, and formats clean whyItFits", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const threeOneHourPlaces: LocalPlace[] = [
        {
          id: 301,
          googlePlaceId: "gsearch:32.95,-97.02:cozby-library",
          name: "Cozby Library and Community Commons",
          category: "library",
          address: "177 N Heartz Rd, Coppell, TX 75019",
          lat: 32.9546,
          lng: -97.015,
          distanceMeters: 5600,
          distanceLabel: "~10 min drive",
          rating: 4.8,
          userRatingCount: 310,
          isOpenNow: null,
          openStatusLabel: "Hours unavailable",
          suggestedBucket: "one_hour",
          isOutdoor: false,
          websiteUrl: "https://www.coppelltx.gov/177/Library",
          mapsUrl: "https://www.google.com/maps/place/Cozby+Library",
          source: "gemini_search",
        },
        {
          id: 302,
          googlePlaceId: "gsearch:32.95,-97.02:play-street-museum",
          name: "Play Street Museum",
          category: "indoor_play",
          address: "2940 Justin Rd, Highland Village, TX 75077",
          lat: 32.9546,
          lng: -97.015,
          distanceMeters: 10500,
          distanceLabel: "~15 min drive",
          rating: 4.9,
          userRatingCount: 420,
          isOpenNow: true,
          openStatusLabel: "Open now",
          suggestedBucket: "one_hour",
          isOutdoor: false,
          websiteUrl: "https://www.playstreetmuseum.com/",
          mapsUrl: "https://www.google.com/maps/place/Play+Street+Museum",
          source: "gemini_search",
        },
        {
          id: 303,
          googlePlaceId: "gsearch:32.95,-97.02:andrew-brown-playground",
          name: "Andrew Brown Park East Playground",
          category: "playground",
          address: "260 Parkway Blvd, Coppell, TX 75019",
          lat: 32.9546,
          lng: -97.015,
          distanceMeters: 4200,
          distanceLabel: "~5–10 min drive",
          rating: 4.7,
          userRatingCount: 260,
          isOpenNow: true,
          openStatusLabel: "Open now",
          suggestedBucket: "one_hour",
          isOutdoor: true,
          websiteUrl: "https://www.coppelltx.gov/parks",
          mapsUrl: "https://www.google.com/maps/place/Andrew+Brown+Park+East",
          source: "gemini_search",
        },
      ];

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: threeOneHourPlaces,
        learning: makeEmptyLearning(),
        locationLabel: "Coppell, TX",
      });

      expect(result.buckets.one_hour).toHaveLength(4);
      // First 3 items are the 3 real POIs, 4th item is the at-home fallback
      expect(
        result.buckets.one_hour.slice(0, 3).every((i) => i.sourceType === "place")
      ).toBe(true);
      expect(result.buckets.one_hour[3]?.sourceType).toBe("generic");

      // Descriptions omit redundant street address while keeping address on the item
      const cozby = result.buckets.one_hour.find(
        (i) => i.title === "Cozby Library and Community Commons"
      );
      expect(cozby).toBeDefined();
      expect(cozby?.address).toBe("177 N Heartz Rd, Coppell, TX 75019");
      expect(cozby?.description).not.toContain("Located at");
      expect(cozby?.description).not.toContain("177 N Heartz Rd");
      expect(cozby?.whyItFits).toMatch(/^~10 min drive — /);
      expect(cozby?.whyItFits).not.toContain("away");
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
  it("auto-detects GEMINI_API_KEY, calls gemini-3.5-flash-lite, and merges Korean title/description/whyItFits", async () => {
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
        "/models/gemini-3.5-flash-lite:generateContent?key=test-gemini-secret-key"
      );
      const requestBody = String(calledInit?.body ?? "");
      expect(requestBody).toContain("강남구, 서울");
      expect(requestBody).toContain("Locale: ko");

      expect(result.provider).toBe("gemini:gemini-3.5-flash-lite");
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

describe("URL sanitization & clickable place links", () => {
  it("permits http/https URLs and rejects javascript:, data:, and malformed strings", () => {
    expect(sanitizeExternalUrl("https://www.paloalto.gov/jmz")).toBe(
      "https://www.paloalto.gov/jmz"
    );
    expect(sanitizeExternalUrl("http://example.com/park")).toBe(
      "http://example.com/park"
    );
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeExternalUrl("not a url")).toBeNull();
    expect(sanitizeExternalUrl("")).toBeNull();
    expect(sanitizeExternalUrl(null)).toBeNull();
  });

  it("prioritizes Website first (then Directions), and falls back to Events & Hours + Directions when website is missing", () => {
    const enLinks = buildPlaceLinks({
      name: "Palo Alto Junior Museum & Zoo",
      address: "1451 Middlefield Rd, Palo Alto, CA",
      mapsQuery: "Palo Alto Junior Museum & Zoo, Palo Alto, CA",
      websiteUrl: "https://www.cityofpaloalto.org/jmz",
      locationLabel: "Palo Alto, CA",
      locale: "en",
    });

    expect(enLinks.map((l) => l.kind)).toEqual(["website", "maps"]);
    expect(enLinks[0]).toEqual({
      kind: "website",
      label: "Visit Website",
      url: "https://www.cityofpaloalto.org/jmz",
    });
    expect(enLinks[1]).toEqual({
      kind: "maps",
      label: "Directions",
      url: `https://www.google.com/maps/place/${encodeURIComponent("Palo Alto Junior Museum & Zoo, 1451 Middlefield Rd, Palo Alto, CA")}`,
    });

    const koLinks = buildPlaceLinks({
      name: "서울숲",
      websiteUrl: "javascript:evil()",
      locationLabel: "성동구, 서울",
      locale: "ko",
    });

    expect(koLinks.map((l) => l.kind)).toEqual(["search", "maps"]);
    expect(koLinks[0]?.label).toBe("일정·운영시간");
    expect(koLinks[0]?.url).toContain("https://www.google.com/search?q=");
    expect(koLinks[0]?.url).toContain("hours%20events");
    expect(koLinks[1]).toEqual({
      kind: "maps",
      label: "길찾기",
      url: `https://www.google.com/maps/place/${encodeURIComponent("서울숲, 성동구, 서울")}`,
    });
  });

  it("attaches Website-first or Events & Hours + Directions links to deterministic fallback place cards", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();
      const places = makeSamplePlaces().map((p) => ({
        ...p,
        mapsUrl: `https://www.google.com/maps/place/${encodeURIComponent(p.name)}`,
        websiteUrl:
          p.googlePlaceId === "place_walkable_library"
            ? "https://sfpl.org"
            : null,
      }));

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places,
        learning: makeEmptyLearning(),
        locationLabel: "San Francisco",
      });

      const placeCards = TIME_BUCKETS.flatMap((b) => result.buckets[b]).filter(
        (item) => item.sourceType === "place"
      );
      expect(placeCards.length).toBeGreaterThan(0);
      for (const card of placeCards) {
        expect(card.links).toBeDefined();
        if (card.id === "place:place_walkable_library") {
          expect(card.links!.map((l) => l.kind)).toEqual(["website", "maps"]);
        } else {
          expect(card.links!.map((l) => l.kind)).toEqual(["search", "maps"]);
        }
      }
    } finally {
      sqlite.close();
    }
  });
});

describe("rankRecommendations (true generative + locally-grounded Gemini mode)", () => {
  it("generates brand-new custom and place items with clickable links, strips unsafe URLs, and includes excludeTitles in prompt", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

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
                              sourceType: "custom",
                              title: "Muffin-Tin Color Pom-Pom Rescue",
                              description:
                                "Drop colorful pom-poms into a muffin tin and hand Leo kitchen tongs or a spoon to rescue matching colors into a bowl. Turn it into a cheer-every-scoop mini game.",
                              whyItFits:
                                "Zero-mess fine-motor play for a 22-month-old right before heading out.",
                              setting: "indoor",
                              energyLevel: "calm",
                              prepMinutes: 2,
                              materials: ["Muffin tin", "Large pom-poms", "Spoon"],
                              tags: ["fine-motor", "colors", "indoor"],
                            },
                          ],
                          two_hours: [
                            {
                              sourceType: "place",
                              title: "Palo Alto Junior Museum & Zoo",
                              description:
                                "Start at the outdoor flamingo and tortoise habitats before moving indoors to the toddler-height water and ball-drop tables. Pack a snack for the shaded courtyard benches.",
                              whyItFits:
                                "Tailored for a 22-month-old animal lover on a sunny Palo Alto morning.",
                              setting: "either",
                              energyLevel: "moderate",
                              prepMinutes: 10,
                              materials: ["Stroller", "Snacks", "Water bottle"],
                              tags: ["animals", "museum", "outings"],
                              address: "1451 Middlefield Rd, Palo Alto, CA",
                              mapsQuery: "Palo Alto Junior Museum & Zoo, Palo Alto, CA",
                              websiteUrl: "https://www.cityofpaloalto.org/jmz",
                            },
                            {
                              sourceType: "place",
                              title: "Rinconada Park Duck & Train Watch",
                              description:
                                "Stroll the shaded loop near the playground and bring a cardboard tube as a 'spyglass' to spot squirrels and birds. Stop at the toddler swings before heading home.",
                              whyItFits:
                                "Easy local outing in Palo Alto with gentle movement.",
                              setting: "outdoor",
                              energyLevel: "active",
                              prepMinutes: 5,
                              materials: ["Sun hat", "Water bottle"],
                              tags: ["park", "nature", "outings"],
                              mapsQuery: "Rinconada Park, Palo Alto, CA",
                              websiteUrl: "javascript:alert('xss')",
                            },
                          ],
                        },
                      }),
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [
                    {
                      web: {
                        title: "Palo Alto Junior Museum & Zoo",
                        uri: "https://www.cityofpaloalto.org/jmz",
                      },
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
        childName: "Leo",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        locationLabel: "Palo Alto, CA",
        excludeTitles: ["Sink Water Pouring Station", "Old Playground Walk"],
        refreshNonce: 2,
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-3.5-flash-lite",
        },
        fetchImpl: mockedFetch,
      });

      expect(mockedFetch).toHaveBeenCalledTimes(1);
      const [, init] = mockedFetch.mock.calls[0]!;
      const bodyObj = JSON.parse(String(init?.body ?? "{}")) as {
        contents?: Array<{ parts?: Array<{ text?: string }> }>;
        tools?: Array<{ google_search?: Record<string, never> }>;
        generationConfig?: {
          temperature?: number;
          maxOutputTokens?: number;
          responseMimeType?: string;
        };
      };
      expect(bodyObj.tools).toEqual([{ google_search: {} }]);
      expect(bodyObj.generationConfig?.temperature).toBe(1.0);
      expect(bodyObj.generationConfig?.maxOutputTokens).toBe(8192);
      expect(bodyObj.generationConfig?.responseMimeType).toBeUndefined();

      const promptText = bodyObj.contents?.[0]?.parts?.[0]?.text ?? "";
      expect(promptText).toContain("Avoid repeating these recently shown ideas:");
      expect(promptText).toContain("Sink Water Pouring Station");
      expect(promptText).toContain("Old Playground Walk");
      expect(promptText).toContain("exact official venue name + full street address");
      expect(promptText).toContain('real official "websiteUrl"');
      expect(promptText).toContain("Prioritize real POIs: return 2–3 real grounded POIs");
      expect(promptText).toContain("Do NOT repeat the street address inside 'description'");

      expect(result.provider).toBe("gemini:gemini-3.5-flash-lite");

      // Brand-new custom idea in quick bucket
      const quickTop = result.buckets.quick[0]!;
      expect(quickTop.id).toBe("gen:quick:0");
      expect(quickTop.sourceType).toBe("custom");
      expect(quickTop.activityId).toBeNull();
      expect(quickTop.placeCacheId).toBeNull();
      expect(quickTop.title).toBe("Muffin-Tin Color Pom-Pom Rescue");

      // Brand-new locally-grounded place with Website-first + /maps/place/ POI link
      const jmz = result.buckets.two_hours[0]!;
      expect(jmz.id).toBe("gen:two_hours:0");
      expect(jmz.sourceType).toBe("place");
      expect(jmz.links?.map((l) => l.kind)).toEqual(["website", "maps"]);
      expect(jmz.links?.[0]).toEqual({
        kind: "website",
        label: "Visit Website",
        url: "https://www.cityofpaloalto.org/jmz",
      });
      expect(jmz.links?.[1]).toEqual({
        kind: "maps",
        label: "Directions",
        url: `https://www.google.com/maps/place/${encodeURIComponent("Palo Alto Junior Museum & Zoo, 1451 Middlefield Rd, Palo Alto, CA")}`,
      });

      // Brand-new place with unsafe javascript: websiteUrl -> stripped cleanly, falls back to [search, maps]!
      const rinconada = result.buckets.two_hours[1]!;
      expect(rinconada.id).toBe("gen:two_hours:1");
      expect(rinconada.sourceType).toBe("place");
      expect(rinconada.links?.map((l) => l.kind)).toEqual(["search", "maps"]);
      expect(rinconada.links?.[1]?.url).toBe(
        `https://www.google.com/maps/place/${encodeURIComponent("Rinconada Park, Palo Alto, CA")}`
      );
      expect(
        rinconada.links?.some((l) => l.url.toLowerCase().includes("javascript:"))
      ).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("auto-discovers a working Gemini Flash model via /models when default model returns 404", async () => {
    clearGeminiModelCache();
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const mockedFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("gemini-3.5-flash-lite:generateContent")) {
          return new Response(
            JSON.stringify({ error: { message: "Model not found" } }),
            { status: 404 }
          );
        }
        if (url.includes("/models?key=")) {
          return new Response(
            JSON.stringify({
              models: [
                {
                  name: "models/gemini-flash-latest",
                  supportedGenerationMethods: ["generateContent"],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("gemini-flash-latest:generateContent")) {
          return new Response(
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
                                sourceType: "place",
                                title: "Las Colinas Canal Duck Walk",
                                description:
                                  "Stroll along the shaded Mandalay Canal path spotting ducks and water taxis.",
                                whyItFits:
                                  "Easy stroller-friendly walk right in Las Colinas for a 22-month-old.",
                                setting: "outdoor",
                                energyLevel: "moderate",
                                prepMinutes: 5,
                                materials: ["Stroller", "Water cup"],
                                tags: ["walk", "ducks"],
                                mapsQuery: "Mandalay Canal Walk, Las Colinas, Irving TX",
                              },
                            ],
                          },
                        }),
                      },
                    ],
                  },
                  groundingMetadata: {
                    groundingChunks: [
                      {
                        web: {
                          title: "Mandalay Canal Walk at Las Colinas",
                          uri: "https://www.irvingtexas.com/listing/mandalay-canal-walk-at-las-colinas/123/",
                        },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Unexpected URL", { status: 500 });
      });

      const result = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        locationLabel: "Las Colinas, Irving",
        locale: "en",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
        },
        fetchImpl: mockedFetch,
      });

      expect(result.provider).toBe("gemini:gemini-flash-latest");
      expect(result.providerNote).toBeNull();
      expect(result.buckets.quick[0]?.title).toBe("Las Colinas Canal Duck Walk");
      expect(result.buckets.quick[0]?.links?.[0]).toEqual({
        kind: "website",
        label: "Visit Website",
        url: "https://www.irvingtexas.com/listing/mandalay-canal-walk-at-las-colinas/123/",
      });
      expect(mockedFetch).toHaveBeenCalledTimes(3);
    } finally {
      clearGeminiModelCache();
      sqlite.close();
    }
  });

  it("recovers complete bucket items when Gemini JSON is truncated mid-string near the end", () => {
    const truncated = `{
      "buckets": {
        "quick": [
          {"sourceType":"custom","title":"Colander Pipe-Cleaner Threading","description":"Flip a colander upside down and poke pipe cleaners through the holes.","whyItFits":"Great fine-motor challenge for 22m."}
        ],
        "one_hour": [
          {"sourceType":"place","title":"Cozby Library Storytime","description":"Visit the children's wing for board books and wooden train table.","whyItFits":"Shaded indoor fun in Coppell."},
          {"sourceType":"custom","title":"Truncated item","description":"This string gets cut off mid-sentence before closing`;

    const recovered = parseLlmBucketsJson(truncated) as {
      buckets: Record<string, Array<{ title: string }>>;
    };

    expect(recovered.buckets.quick).toHaveLength(1);
    expect(recovered.buckets.quick[0]?.title).toBe("Colander Pipe-Cleaner Threading");
    expect(recovered.buckets.one_hour).toHaveLength(1);
    expect(recovered.buckets.one_hour[0]?.title).toBe("Cozby Library Storytime");
  });

  it("parses grounded Gemini responses wrapped in prose and markdown fences cleanly", () => {
    const proseFenced = `Here are your ideas for Coppell today:\n\`\`\`json\n${JSON.stringify({
      buckets: {
        one_hour: [
          {
            sourceType: "place",
            title: "Cozby Library and Community Commons",
            description: "Explore the toddler board-book corner and wooden train table.",
            whyItFits: "Calm indoor storytime spot.",
          },
        ],
      },
    })}\n\`\`\`\nEnjoy your outing!`;

    const parsedFenced = parseLlmBucketsJson(proseFenced) as {
      buckets: Record<string, Array<{ title: string }>>;
    };
    expect(parsedFenced.buckets.one_hour).toHaveLength(1);
    expect(parsedFenced.buckets.one_hour[0]?.title).toBe(
      "Cozby Library and Community Commons"
    );

    const proseBare = `Sure! Here is the JSON payload:\n{"buckets":{"quick":[{"sourceType":"custom","title":"Kitchen Whisk Pom-Pom Pull","description":"Stuff pom-poms into a whisk for Leo to pull out.","whyItFits":"Quick fine-motor win."}]}}\nLet me know if you want more!`;
    const parsedBare = parseLlmBucketsJson(proseBare) as {
      buckets: Record<string, Array<{ title: string }>>;
    };
    expect(parsedBare.buckets.quick).toHaveLength(1);
    expect(parsedBare.buckets.quick[0]?.title).toBe("Kitchen Whisk Pom-Pom Pull");
  });

  it("prioritizes grounded POIs with verified websites FIRST ahead of non-website POIs and at-home DIY activities", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const mockedFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: `Here are your ideas:\n\`\`\`json\n${JSON.stringify({
                        buckets: {
                          one_hour: [
                            {
                              sourceType: "custom",
                              title: "Cardboard Box Car Ramp",
                              description: "Prop a flattened Amazon box against the couch as a gentle car ramp.",
                              whyItFits: "Quick indoor fun at home.",
                            },
                            {
                              sourceType: "place",
                              title: "Neighborhood Pocket Green",
                              description: "Walk to the grassy pocket green to spot squirrels and roll a ball.",
                              whyItFits: "Fresh air close by.",
                              mapsQuery: "Neighborhood Pocket Green, Coppell, TX",
                              websiteUrl: null,
                            },
                            {
                              sourceType: "place",
                              title: "Cozby Library Toddler Storytime",
                              description: "Drop in for morning rhymes and play at the children's wing wooden train table.",
                              whyItFits: "Real local library outing with official schedule.",
                              address: "177 N Heartz Rd, Coppell, TX 75019",
                              mapsQuery: "Cozby Library and Community Commons, 177 N Heartz Rd, Coppell, TX 75019",
                              websiteUrl: "https://www.coppelltx.gov/177/Library",
                            },
                          ],
                        },
                      })}\n\`\`\``,
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [
                    {
                      web: {
                        title: "Cozby Library and Community Commons | Coppell, TX",
                        uri: "https://www.coppelltx.gov/177/Library",
                      },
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
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: [],
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-3.5-flash-lite",
        },
        fetchImpl: mockedFetch,
      });

      // Tier 0 (POI with verified website) -> Tier 1 (POI without website) -> Tier 2 (at-home custom)
      expect(result.buckets.one_hour[0]?.title).toBe(
        "Cozby Library Toddler Storytime"
      );
      expect(result.buckets.one_hour[0]?.links?.[0]).toEqual({
        kind: "website",
        label: "Visit Website",
        url: "https://www.coppelltx.gov/177/Library",
      });
      expect(result.buckets.one_hour[1]?.title).toBe(
        "Neighborhood Pocket Green"
      );
      expect(result.buckets.one_hour[2]?.title).toBe(
        "Cardboard Box Car Ramp"
      );
    } finally {
      sqlite.close();
    }
  });

  it("rejects hallucinated place items when LLM response is NOT grounded (OpenAI & Gemini 400 non-grounded fallback)", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      // 1) OpenAI (isGrounded = false) tries to invent a fake place
      const openAiFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    buckets: {
                      one_hour: [
                        {
                          sourceType: "place",
                          title: "Hallucinated Unicorn Splash Kingdom",
                          description: "A completely made-up water park.",
                          whyItFits: "Made up by ungrounded LLM.",
                          address: "999 Fake Blvd, Nowhere, TX",
                          mapsQuery: "Hallucinated Unicorn Splash Kingdom",
                          websiteUrl: "https://fake-unicorn-park.example.com",
                        },
                        {
                          sourceType: "custom",
                          title: "Tupperware Drum Band",
                          description: "Flip bowls upside down and tap rhythms with wooden spoons.",
                          whyItFits: "Easy musical play at home.",
                          websiteUrl: "https://fake-custom-link.example.com",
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

      const openAiResult = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "openai",
          apiKey: "test-openai-key",
        },
        fetchImpl: openAiFetch,
      });

      const openAiOneHourTitles = openAiResult.buckets.one_hour.map((i) => i.title);
      expect(openAiOneHourTitles).not.toContain("Hallucinated Unicorn Splash Kingdom");
      const drumBand = openAiResult.buckets.one_hour.find(
        (i) => i.title === "Tupperware Drum Band"
      );
      expect(drumBand).toBeDefined();
      expect(drumBand?.links).toBeUndefined();

      // 2) Gemini returns 400 on google_search -> retries without tools (isGrounded = false) -> invented place rejected!
      let callCount = 0;
      const gemini400Fetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
        callCount += 1;
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          tools?: unknown[];
          generationConfig?: { responseMimeType?: string };
        };
        if (callCount === 1) {
          expect(body.tools).toEqual([{ google_search: {} }]);
          return new Response(
            JSON.stringify({ error: { message: "Tool google_search not supported" } }),
            { status: 400 }
          );
        }
        expect(body.tools).toBeUndefined();
        expect(body.generationConfig?.responseMimeType).toBe("application/json");
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        buckets: {
                          two_hours: [
                            {
                              sourceType: "place",
                              title: "Invented Nonexistent Aquarium",
                              description: "Made-up venue without search grounding.",
                              whyItFits: "Should be dropped.",
                              mapsQuery: "Invented Nonexistent Aquarium",
                              websiteUrl: "https://fake-aquarium.example.com",
                            },
                            {
                              sourceType: "custom",
                              title: "Blanket Fort Picnic",
                              description: "Drape a sheet over two chairs and share apple slices inside.",
                              whyItFits: "Cozy indoor retreat.",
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
        );
      });

      const geminiResult = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: makeSamplePlaces(),
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-3.5-flash-lite",
        },
        fetchImpl: gemini400Fetch,
      });

      expect(gemini400Fetch).toHaveBeenCalledTimes(2);
      const twoHourTitles = geminiResult.buckets.two_hours.map((i) => i.title);
      expect(twoHourTitles).not.toContain("Invented Nonexistent Aquarium");
      expect(twoHourTitles).toContain("Blanket Fort Picnic");
    } finally {
      sqlite.close();
    }
  });

  it("replaces or strips hallucinated websiteUrls that do not match groundingChunks", async () => {
    // Unit verification of matchVerifiedWebsiteUrl
    expect(
      matchVerifiedWebsiteUrl({
        title: "Cozby Library",
        candidateWebsiteUrl: "https://totally-made-up-domain.example.com/library",
        knownPlaceWebsiteUrl: null,
        groundingSources: [
          {
            title: "Cozby Library and Community Commons",
            uri: "https://www.coppelltx.gov/177/Library",
          },
        ],
      })
    ).toBe("https://www.coppelltx.gov/177/Library");

    expect(
      matchVerifiedWebsiteUrl({
        title: "Unmatched Mystery Playground",
        candidateWebsiteUrl: "https://hallucinated-playground.example.com",
        knownPlaceWebsiteUrl: null,
        groundingSources: [
          {
            title: "Cozby Library and Community Commons",
            uri: "https://www.coppelltx.gov/177/Library",
          },
        ],
      })
    ).toBeNull();

    expect(
      matchVerifiedWebsiteUrl({
        title: "Neighborhood Branch Library",
        candidateWebsiteUrl: "https://hallucinated.example.com",
        knownPlaceWebsiteUrl: "https://sfpl.org",
        groundingSources: [],
      })
    ).toBe("https://sfpl.org/");

    // End-to-end verification in rankRecommendations
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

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
                          one_hour: [
                            {
                              sourceType: "place",
                              title: "Cozby Library Storytime",
                              description: "Morning board books and wooden trains.",
                              whyItFits: "Great for 22m.",
                              address: "177 N Heartz Rd, Coppell, TX 75019",
                              websiteUrl: "https://hallucinated-cozby-url.example.com",
                            },
                            {
                              sourceType: "place",
                              title: "Wagon Wheel Greenbelt",
                              description: "Shaded stroller loop along the creek.",
                              whyItFits: "Easy walk.",
                              mapsQuery: "Wagon Wheel Park, Coppell, TX",
                              websiteUrl: "https://hallucinated-wagon-url.example.com",
                            },
                          ],
                        },
                      }),
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [
                    {
                      web: {
                        title: "Cozby Library and Community Commons",
                        uri: "https://www.coppelltx.gov/177/Library",
                      },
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
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: makeWeather(),
        timeOfDay: "morning",
        activities: allActivities,
        places: [],
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-3.5-flash-lite",
        },
        fetchImpl: mockedFetch,
      });

      const cozby = result.buckets.one_hour.find(
        (i) => i.title === "Cozby Library Storytime"
      );
      expect(cozby?.links?.[0]).toEqual({
        kind: "website",
        label: "Visit Website",
        url: "https://www.coppelltx.gov/177/Library",
      });

      const wagon = result.buckets.one_hour.find(
        (i) => i.title === "Wagon Wheel Greenbelt"
      );
      expect(wagon?.links?.map((l) => l.kind)).toEqual(["search", "maps"]);
      expect(
        wagon?.links?.some((l) => l.url.includes("hallucinated-wagon-url"))
      ).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("ranks real indoor POIs FIRST ahead of at-home DIY activities even in cold weather (36°F, outdoorFriendly: false)", async () => {
    const { db, sqlite } = createDatabase(":memory:");
    try {
      seedDatabase(db);
      const allActivities = db.select().from(activities).all();

      const coldWeather = makeWeather({
        temperatureF: 36,
        temperatureC: 2,
        apparentTemperatureF: 31,
        condition: "cold",
        summary: "36°F · Cold",
        outdoorFriendly: false,
        advisory: "Chilly outside — bundle up or pick an indoor spot",
      });

      const placesWithWebsites: LocalPlace[] = [
        {
          id: 201,
          googlePlaceId: "gsearch:32.95,-97.02:cozby-library",
          name: "Cozby Library and Community Commons",
          category: "library",
          address: "177 N Heartz Rd, Coppell, TX 75019",
          lat: 32.9551,
          lng: -97.0082,
          distanceMeters: 640,
          distanceLabel: "~10 min walk",
          rating: 4.8,
          userRatingCount: 310,
          isOpenNow: true,
          openStatusLabel: "Open now",
          suggestedBucket: "one_hour",
          isOutdoor: false,
          websiteUrl: "https://www.coppelltx.gov/177/Library",
          mapsUrl: "https://www.google.com/maps/place/Cozby+Library",
          source: "gemini_search",
        },
        {
          id: 202,
          googlePlaceId: "gsearch:32.95,-97.02:perot-museum",
          name: "Perot Museum of Nature and Science",
          category: "museum",
          address: "2201 N Field St, Dallas, TX 75201",
          lat: 32.7872,
          lng: -96.8067,
          distanceMeters: 4200,
          distanceLabel: "~10 min drive",
          rating: 4.9,
          userRatingCount: 1800,
          isOpenNow: true,
          openStatusLabel: "Open now",
          suggestedBucket: "half_full_day",
          isOutdoor: false,
          websiteUrl: "https://www.perotmuseum.org/",
          mapsUrl: "https://www.google.com/maps/place/Perot+Museum",
          source: "gemini_search",
        },
        {
          id: 203,
          googlePlaceId: "gsearch:32.95,-97.02:chilly-playground",
          name: "Windy Hill Outdoor Playground",
          category: "playground",
          address: "500 Wind Way, Coppell, TX 75019",
          lat: 32.956,
          lng: -97.01,
          distanceMeters: 500,
          distanceLabel: "~5 min walk",
          rating: 4.7,
          userRatingCount: 120,
          isOpenNow: true,
          openStatusLabel: "Open now",
          suggestedBucket: "one_hour",
          isOutdoor: true,
          websiteUrl: "https://www.coppelltx.gov/parks",
          mapsUrl: "https://www.google.com/maps/place/Windy+Hill+Playground",
          source: "gemini_search",
        },
      ];

      // 1) Deterministic ranker in cold weather (36°F): indoor POIs rank FIRST ahead of at-home DIY
      const deterministicResult = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: coldWeather,
        timeOfDay: "morning",
        activities: allActivities,
        places: placesWithWebsites,
        learning: makeEmptyLearning(),
      });

      expect(deterministicResult.buckets.one_hour[0]?.sourceType).toBe("place");
      expect(deterministicResult.buckets.one_hour[0]?.title).toBe(
        "Cozby Library and Community Commons"
      );
      expect(deterministicResult.buckets.one_hour[0]?.setting).toBe("indoor");
      expect(
        deterministicResult.buckets.one_hour.map((i) => i.title)
      ).not.toContain("Windy Hill Outdoor Playground");

      expect(deterministicResult.buckets.half_full_day[0]?.sourceType).toBe("place");
      expect(deterministicResult.buckets.half_full_day[0]?.title).toBe(
        "Perot Museum of Nature and Science"
      );
      expect(deterministicResult.buckets.half_full_day[0]?.setting).toBe("indoor");

      // 2) Grounded Gemini mode in cold weather: prompt includes chilly/wet indoor-POI directive,
      //    and indoor POI with website ranks ahead of outdoor POI and at-home custom DIY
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
                          one_hour: [
                            {
                              sourceType: "custom",
                              title: "Living Room Masking-Tape Road",
                              description: "Tape a quick road across the rug for toy cars.",
                              whyItFits: "Warm indoor DIY.",
                              setting: "indoor",
                            },
                            {
                              sourceType: "place",
                              title: "Windy Hill Outdoor Playground",
                              description: "Bundle up for a quick swing session.",
                              whyItFits: "Close by.",
                              setting: "outdoor",
                              address: "500 Wind Way, Coppell, TX 75019",
                              websiteUrl: "https://www.coppelltx.gov/parks",
                            },
                            {
                              sourceType: "place",
                              title: "Cozby Library and Community Commons",
                              description: "Warm up in the children's wing with board books and wooden trains.",
                              whyItFits: "Cozy indoor outing for a 36°F morning.",
                              setting: "indoor",
                              address: "177 N Heartz Rd, Coppell, TX 75019",
                              websiteUrl: "https://www.coppelltx.gov/177/Library",
                            },
                          ],
                        },
                      }),
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [
                    {
                      web: {
                        title: "Cozby Library and Community Commons",
                        uri: "https://www.coppelltx.gov/177/Library",
                      },
                    },
                    {
                      web: {
                        title: "Coppell Parks",
                        uri: "https://www.coppelltx.gov/parks",
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const geminiResult = await rankRecommendations({
        childAgeMonths: 22,
        childName: "Leo",
        locationLabel: "Coppell, TX",
        weather: coldWeather,
        timeOfDay: "morning",
        activities: allActivities,
        places: placesWithWebsites,
        learning: makeEmptyLearning(),
        llmConfig: {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-3.5-flash-lite",
        },
        fetchImpl: mockedFetch,
      });

      const [, init] = mockedFetch.mock.calls[0]!;
      const bodyStr = String(init?.body ?? "");
      expect(bodyStr).toContain("Weather is chilly/wet — prioritize REAL INDOOR POIs");

      // Indoor POI (Tier 0) -> Outdoor POI (Tier 1.5) -> At-home DIY (Tier 2)
      expect(geminiResult.buckets.one_hour[0]?.title).toBe(
        "Cozby Library and Community Commons"
      );
      expect(geminiResult.buckets.one_hour[1]?.title).toBe(
        "Windy Hill Outdoor Playground"
      );
      expect(geminiResult.buckets.one_hour[2]?.title).toBe(
        "Living Room Masking-Tape Road"
      );
    } finally {
      sqlite.close();
    }
  });
});
