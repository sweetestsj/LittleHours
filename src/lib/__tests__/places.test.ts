import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseHandle } from "@/db";
import { placesCache } from "@/db/schema";
import {
  computeAreaKey,
  discoverRealPoisWithGeminiSearch,
  formatDistanceLabel,
  formatEstimatedDriveRange,
  getNearbyPlaces,
  haversineDistanceMeters,
  verifyLiveWebsiteUrl,
} from "@/lib/places";

const openHandles: DatabaseHandle[] = [];

function createTestDb(): DatabaseHandle {
  const handle = createDatabase(":memory:");
  openHandles.push(handle);
  return handle;
}

afterEach(() => {
  while (openHandles.length > 0) {
    openHandles.pop()?.sqlite.close();
  }
  vi.restoreAllMocks();
});

describe("places geo helpers", () => {
  it("computes rounded area key to 2 decimal places", () => {
    expect(computeAreaKey(37.7749, -122.4194)).toBe("37.77,-122.42");
    expect(computeAreaKey(40.7128, -74.006)).toBe("40.71,-74.01");
  });

  it("computes Haversine distance accurately", () => {
    expect(haversineDistanceMeters(37.7749, -122.4194, 37.7749, -122.4194)).toBe(0);
    // ~1.5 km north in San Francisco
    const meters = haversineDistanceMeters(37.7749, -122.4194, 37.7884, -122.4194);
    expect(meters).toBeGreaterThan(1450);
    expect(meters).toBeLessThan(1550);
  });

  it("formats realistic walking and driving travel-time range labels", () => {
    expect(formatDistanceLabel(0)).toBe("Nearby");
    expect(formatDistanceLabel(480)).toBe("~5 min walk");
    expect(formatDistanceLabel(950)).toBe("~10 min walk");
    expect(formatDistanceLabel(1500)).toBe("~15 min walk");
    expect(formatDistanceLabel(3862)).toBe("~5–10 min drive");
    expect(formatDistanceLabel(8000)).toBe("~10 min drive");
    expect(formatDistanceLabel(12000)).toBe("~15 min drive");
    expect(formatDistanceLabel(16000)).toBe("~20 min drive");
    expect(formatDistanceLabel(24000)).toBe("~30 min drive");
    expect(formatDistanceLabel(34000)).toBe("~45 min drive");
    expect(formatDistanceLabel(45000)).toBe("~1 hr drive");
    expect(formatDistanceLabel(60000)).toBe("~1+ hr drive");

    expect(formatEstimatedDriveRange(5)).toBe("~5–10 min drive");
    expect(formatEstimatedDriveRange(10)).toBe("~10 min drive");
    expect(formatEstimatedDriveRange(15)).toBe("~15 min drive");
    expect(formatEstimatedDriveRange(22)).toBe("~20 min drive");
    expect(formatEstimatedDriveRange(30)).toBe("~30 min drive");
    expect(formatEstimatedDriveRange(45)).toBe("~45 min drive");
    expect(formatEstimatedDriveRange(60)).toBe("~1 hr drive");
    expect(formatEstimatedDriveRange(85)).toBe("~1+ hr drive");
  });
});

describe("getNearbyPlaces in explicit opt-in mock mode and default no-mock purge", () => {
  it("generates mock outings only when allowMockFallback is true, and purges them in default mode", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const first = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "",
      useOsmFallback: false,
      allowMockFallback: true,
      now,
    });

    expect(first.length).toBeGreaterThanOrEqual(5);
    expect(first.every((p) => p.source === "mock")).toBe(true);
    expect(first.every((p) => typeof p.id === "number" && p.id > 0)).toBe(true);
    expect(first.every((p) => p.googlePlaceId.startsWith("mock:"))).toBe(true);

    // Second call with allowMockFallback: true reads from SQLite cache
    const second = await getNearbyPlaces(db, 37.773, -122.418, {
      apiKey: "",
      useOsmFallback: false,
      allowMockFallback: true,
      now: now + 60_000,
    });

    expect(second.length).toBe(first.length);
    expect(second.every((p) => p.source === "cache")).toBe(true);

    // Default production call (allowMockFallback omitted) purges stale mock rows and returns []
    const prodResult = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "",
      useOsmFallback: false,
      now: now + 120_000,
    });

    expect(prodResult).toEqual([]);
  });
});

describe("getNearbyPlaces with OpenStreetMap Overpass API", () => {
  it("queries Overpass when Google key is unset, caches OSM places, and serves cache on 2nd call", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const overpassPayload = {
      elements: [
        {
          type: "node",
          id: 1001,
          lat: 37.443,
          lon: -122.142,
          tags: {
            leisure: "playground",
            name: "Heritage Park Playground",
            "addr:street": "Homer Ave",
            "addr:city": "Palo Alto",
            website: "javascript:alert(1)",
          },
        },
        {
          type: "way",
          id: 2002,
          center: { lat: 37.445, lon: -122.145 },
          tags: {
            leisure: "park",
            name: "Rinconada Park",
            "contact:website": "https://www.cityofpaloalto.org/parks/rinconada",
          },
        },
        {
          type: "node",
          id: 3003,
          lat: 37.446,
          lon: -122.141,
          tags: {
            amenity: "library",
            name: "Palo Alto Children's Library",
            "addr:housenumber": "1276",
            "addr:street": "Harriet St",
            website: "https://library.cityofpaloalto.org/",
          },
        },
        {
          // Unnamed element should be skipped
          type: "node",
          id: 4004,
          lat: 37.442,
          lon: -122.143,
          tags: {
            leisure: "playground",
          },
        },
        {
          // Duplicate name further away should be deduplicated
          type: "way",
          id: 5005,
          center: { lat: 37.452, lon: -122.15 },
          tags: {
            leisure: "park",
            name: "Rinconada Park",
          },
        },
      ],
    };

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify(overpassPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const first = await getNearbyPlaces(db, 37.4419, -122.143, {
      apiKey: "",
      fetchImpl: fetchMock,
      now,
    });

    expect(first).toHaveLength(3);
    expect(first.every((p) => p.source === "osm")).toBe(true);
    expect(first.every((p) => p.googlePlaceId.startsWith("osm:"))).toBe(true);
    expect(
      first.every((p) =>
        Boolean(p.mapsUrl?.startsWith("https://www.google.com/maps/place/"))
      )
    ).toBe(true);
    expect(first.map((p) => p.name)).toContain("Heritage Park Playground");
    expect(first.map((p) => p.name)).toContain("Rinconada Park");
    expect(first.map((p) => p.name)).toContain("Palo Alto Children's Library");

    const library = first.find((p) => p.category === "library");
    expect(library?.address).toBe("1276 Harriet St");
    expect(library?.websiteUrl).toBe("https://library.cityofpaloalto.org/");
    expect(library?.mapsUrl).toBe(
      `https://www.google.com/maps/place/${encodeURIComponent("Palo Alto Children's Library, 1276 Harriet St")}/@37.446000,-122.141000,17z`
    );

    const park = first.find((p) => p.category === "park");
    expect(park?.websiteUrl).toBe("https://www.cityofpaloalto.org/parks/rinconada");
    expect(park?.mapsUrl).toBe(
      `https://www.google.com/maps/place/${encodeURIComponent("Rinconada Park")}/@37.445000,-122.145000,17z`
    );

    const playground = first.find((p) => p.category === "playground");
    expect(playground?.websiteUrl).toBeNull();
    expect(playground?.mapsUrl).toContain("/@37.443000,-122.142000,17z");

    // Verify parallel Overpass mirror race
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://overpass-api.de/api/interpreter");
    expect(init?.method).toBe("POST");
    expect(String(init?.body)).toContain("data=");

    // Second call reads from SQLite cache without calling Overpass again and preserves URLs
    const second = await getNearbyPlaces(db, 37.4419, -122.143, {
      apiKey: "",
      fetchImpl: fetchMock,
      now: now + 120_000,
    });

    expect(second).toHaveLength(3);
    expect(second.every((p) => p.source === "cache")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const cachedLibrary = second.find((p) => p.category === "library");
    expect(cachedLibrary?.websiteUrl).toBe("https://library.cityofpaloalto.org/");
    expect(cachedLibrary?.mapsUrl).toBe(library?.mapsUrl);
  });

  it("tries backup Overpass mirror and returns empty array (never fake mock places) when all Overpass mirrors fail", async () => {
    const { db } = createTestDb();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("Aborted", "AbortError"));

    const places = await getNearbyPlaces(db, 37.4419, -122.143, {
      apiKey: "",
      fetchImpl: fetchMock,
      locationLabel: "Palo Alto",
      useGeminiSearchFallback: false,
      now: 1_700_000_000_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(places).toEqual([]);
  });
});

describe("getNearbyPlaces with Google Places API (New)", () => {
  it("queries Google Places with X-Goog-Api-Key, caches results, and serves cache on 2nd call", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        includedTypes?: string[];
      };
      const primaryType = body.includedTypes?.[0] ?? "park";

      if (primaryType === "playground") {
        return new Response(
          JSON.stringify({
            places: [
              {
                id: "ChIJ_playground_1",
                displayName: { text: "Dolores Park Playground" },
                formattedAddress: "19th & Dolores St, San Francisco, CA",
                location: { latitude: 37.777, longitude: -122.421 },
                rating: 4.8,
                userRatingCount: 410,
                currentOpeningHours: { openNow: true },
                types: ["playground", "park"],
                websiteUri: "https://sfrecpark.org/dolores",
                googleMapsUri: "https://maps.google.com/?cid=123456",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (primaryType === "library") {
        return new Response(
          JSON.stringify({
            places: [
              {
                id: "ChIJ_library_1",
                displayName: { text: "SF Public Library — Main Children's Center" },
                formattedAddress: "100 Larkin St, San Francisco, CA",
                location: { latitude: 37.779, longitude: -122.4158 },
                rating: 4.7,
                userRatingCount: 620,
                currentOpeningHours: { openNow: true },
                types: ["library"],
                websiteUri: "https://sfpl.org/locations/main-library",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ places: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const first = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "test-google-key",
      fetchImpl: fetchMock,
      now,
    });

    expect(first).toHaveLength(2);
    expect(first.every((p) => p.source === "google_places")).toBe(true);
    expect(first.every((p) => typeof p.id === "number" && p.id > 0)).toBe(true);
    expect(first.map((p) => p.name)).toContain("Dolores Park Playground");
    expect(first.map((p) => p.name)).toContain(
      "SF Public Library — Main Children's Center"
    );

    const dolores = first.find((p) => p.googlePlaceId === "ChIJ_playground_1");
    expect(dolores?.websiteUrl).toBe("https://sfrecpark.org/dolores");
    expect(dolores?.mapsUrl).toBe("https://maps.google.com/?cid=123456");

    const sfpl = first.find((p) => p.googlePlaceId === "ChIJ_library_1");
    expect(sfpl?.websiteUrl).toBe("https://sfpl.org/locations/main-library");
    expect(sfpl?.mapsUrl).toBe(
      new URL(
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("SF Public Library — Main Children's Center")}&query_place_id=ChIJ_library_1`
      ).toString()
    );

    // Verify headers sent to Google Places API (New)
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://places.googleapis.com/v1/places:searchNearby");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("test-google-key");
    expect(headers["X-Goog-FieldMask"]).toContain("places.displayName");
    expect(headers["X-Goog-FieldMask"]).toContain("places.websiteUri");
    expect(headers["X-Goog-FieldMask"]).toContain("places.googleMapsUri");

    // Second call hits SQLite cache without calling fetch again and preserves URLs
    const second = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "test-google-key",
      fetchImpl: fetchMock,
      now: now + 30_000,
    });

    expect(second).toHaveLength(2);
    expect(second.every((p) => p.source === "cache")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    const cachedDolores = second.find((p) => p.googlePlaceId === "ChIJ_playground_1");
    expect(cachedDolores?.websiteUrl).toBe("https://sfrecpark.org/dolores");
    expect(cachedDolores?.mapsUrl).toBe("https://maps.google.com/?cid=123456");
  });

  it("returns empty array (never fake mock places) when Google Places and Overpass both return HTTP 500", async () => {
    const { db } = createTestDb();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Internal Server Error", { status: 500 }));

    const places = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "test-google-key",
      fetchImpl: fetchMock,
      useGeminiSearchFallback: false,
      now: 1_700_000_000_000,
    });

    expect(places).toEqual([]);
  });

  it("reconstructs accurate POI Maps URLs when reading legacy cached rows without mapsUrl", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;
    const areaKey = computeAreaKey(32.9546, -97.015);

    db.insert(placesCache)
      .values([
        {
          areaKey,
          category: "library",
          googlePlaceId: "ChIJ_cozby_legacy",
          name: "Cozby Library and Community Commons",
          address: "177 N Heartz Rd, Coppell, TX 75019",
          lat: 32.9551,
          lng: -97.0082,
          rating: 4.8,
          userRatingCount: 310,
          openingHoursJson: null,
          isOpenNow: true,
          distanceMeters: 640,
          rawPayloadJson: JSON.stringify({
            websiteUri: "https://www.coppelltx.gov/196/Library",
          }),
          fetchedAt: now - 10_000,
          expiresAt: now + 60_000,
        },
        {
          areaKey,
          category: "park",
          googlePlaceId: "osm:way:998877",
          name: "Andrew Brown Park East",
          address: "260 Parkway Blvd, Coppell, TX 75019",
          lat: 32.9612,
          lng: -97.0045,
          rating: null,
          userRatingCount: null,
          openingHoursJson: null,
          isOpenNow: null,
          distanceMeters: 1200,
          rawPayloadJson: JSON.stringify({
            type: "way",
            id: 998877,
          }),
          fetchedAt: now - 10_000,
          expiresAt: now + 60_000,
        },
      ])
      .run();

    const cached = await getNearbyPlaces(db, 32.9546, -97.015, {
      apiKey: "",
      now,
    });

    expect(cached).toHaveLength(2);
    expect(cached.every((p) => p.source === "cache")).toBe(true);

    const cozby = cached.find((p) => p.googlePlaceId === "ChIJ_cozby_legacy");
    expect(cozby?.websiteUrl).toBe("https://www.coppelltx.gov/196/Library");
    expect(cozby?.mapsUrl).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Cozby Library and Community Commons")}&query_place_id=ChIJ_cozby_legacy`
    );

    const park = cached.find((p) => p.googlePlaceId === "osm:way:998877");
    expect(park?.mapsUrl).toBe(
      `https://www.google.com/maps/place/${encodeURIComponent("Andrew Brown Park East, 260 Parkway Blvd, Coppell, TX 75019")}/@32.961200,-97.004500,17z`
    );
  });
});

describe("getNearbyPlaces with Gemini Google Search POI discovery", () => {
  it("falls back to Gemini Search when Overpass returns empty, verifies groundingChunks URLs, caches with gsearch: prefix, and serves cache on 2nd call", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("overpass")) {
        return new Response(JSON.stringify({ elements: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        {
                          name: "Cozby Library and Community Commons",
                          category: "library",
                          address: "177 N Heartz Rd, Coppell, TX 75019",
                          websiteUrl: "https://www.coppelltx.gov/177/Library",
                          driveMinutes: 8,
                        },
                        {
                          name: "Perot Museum of Nature and Science",
                          category: "museum",
                          address: "2201 N Field St, Dallas, TX 75201",
                          websiteUrl: "https://hallucinated-perot.example.com",
                          driveMinutes: 30,
                        },
                        {
                          name: "Andrew Brown Park East",
                          category: "park",
                          address: "260 Parkway Blvd, Coppell, TX 75019",
                          websiteUrl: "https://unverified-fake-park.example.com",
                        },
                      ]),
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
                    {
                      web: {
                        title: "Perot Museum of Nature and Science - Moody Family Children's Museum",
                        uri: "https://www.perotmuseum.org/",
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

    const first = await getNearbyPlaces(db, 32.9546, -97.015, {
      apiKey: "",
      geminiApiKey: "test-gemini-key",
      locationLabel: "Coppell, TX",
      fetchImpl: fetchMock,
      now,
    });

    expect(first).toHaveLength(3);
    expect(first.every((p) => p.source === "gemini_search")).toBe(true);
    expect(first.every((p) => p.googlePlaceId.startsWith("gsearch:32.95,-97.02:"))).toBe(true);
    expect(first.every((p) => !p.distanceLabel.includes("0.1 mi"))).toBe(true);
    expect(first.every((p) => !p.distanceLabel.includes("1 min walk"))).toBe(true);

    const cozby = first.find((p) => p.name === "Cozby Library and Community Commons");
    expect(cozby?.category).toBe("library");
    expect(cozby?.isOutdoor).toBe(false);
    expect(cozby?.distanceLabel).toBe("~10 min drive");
    expect(cozby?.distanceMeters).toBe(5600);
    expect(cozby?.websiteUrl).toBe("https://www.coppelltx.gov/177/Library");
    expect(cozby?.mapsUrl).toBe(
      `https://www.google.com/maps/place/${encodeURIComponent("Cozby Library and Community Commons, 177 N Heartz Rd, Coppell, TX 75019")}`
    );

    // Hallucinated URL replaced with keyword-matched grounding chunk URI
    const perot = first.find((p) => p.name === "Perot Museum of Nature and Science");
    expect(perot?.category).toBe("museum");
    expect(perot?.isOutdoor).toBe(false);
    expect(perot?.distanceLabel).toBe("~30 min drive");
    expect(perot?.distanceMeters).toBe(21000);
    expect(perot?.suggestedBucket).toBe("half_full_day");
    expect(perot?.websiteUrl).toBe("https://www.perotmuseum.org/");

    // Unmatched hallucinated URL stripped cleanly to null; missing driveMinutes falls back to "In your area"
    const park = first.find((p) => p.name === "Andrew Brown Park East");
    expect(park?.category).toBe("park");
    expect(park?.distanceLabel).toBe("In your area");
    expect(park?.websiteUrl).toBeNull();

    // Verify Gemini call included google_search tool, temperature: 1.0, 12 POIs, and driveMinutes
    const geminiCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("generativelanguage.googleapis.com")
    );
    expect(geminiCall).toBeDefined();
    const geminiBody = JSON.parse(String(geminiCall?.[1]?.body ?? "{}")) as {
      tools?: unknown[];
      generationConfig?: { temperature?: number };
      contents?: Array<{ parts?: Array<{ text?: string }> }>;
    };
    expect(geminiBody.tools).toEqual([{ google_search: {} }]);
    expect(geminiBody.generationConfig?.temperature).toBe(1.0);
    const promptText = geminiBody.contents?.[0]?.parts?.[0]?.text ?? "";
    expect(promptText).toContain(new Date(now).toISOString().slice(0, 10));
    expect(promptText).toContain("12 real, currently operating");
    expect(promptText).toContain('"driveMinutes"');

    const callsAfterFirst = fetchMock.mock.calls.length;

    // Second call serves from SQLite cache with no additional network calls and preserves drive ranges
    const second = await getNearbyPlaces(db, 32.9546, -97.015, {
      apiKey: "",
      geminiApiKey: "test-gemini-key",
      locationLabel: "Coppell, TX",
      fetchImpl: fetchMock,
      now: now + 60_000,
    });

    expect(second).toHaveLength(3);
    expect(second.every((p) => p.source === "cache")).toBe(true);
    expect(second.every((p) => !p.distanceLabel.includes("0.1 mi"))).toBe(true);
    expect(second.every((p) => !p.distanceLabel.includes("1 min walk"))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst);
    expect(
      second.find((p) => p.name === "Cozby Library and Community Commons")?.websiteUrl
    ).toBe("https://www.coppelltx.gov/177/Library");
    expect(
      second.find((p) => p.name === "Cozby Library and Community Commons")?.distanceLabel
    ).toBe("~10 min drive");
    expect(
      second.find((p) => p.name === "Perot Museum of Nature and Science")?.distanceLabel
    ).toBe("~30 min drive");
    expect(
      second.find((p) => p.name === "Andrew Brown Park East")?.distanceLabel
    ).toBe("In your area");
  });

  it("verifies live HTTP websites when groundingChunks is empty: keeps HTTP 200 venues and drops 404 or missing-URL venues", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        {
                          name: "Cozby Library and Community Commons",
                          category: "library",
                          address: "177 N Heartz Rd, Coppell, TX 75019",
                          websiteUrl: "https://www.coppelltx.gov/177/Library",
                        },
                        {
                          name: "Made Up Indoor Playland",
                          category: "indoor_play",
                          address: "123 Fake St, Coppell, TX",
                          websiteUrl: "https://fake-broken-404.example.com",
                        },
                        {
                          name: "Unverified Mystery Park",
                          category: "park",
                          address: "456 Unknown Way, Coppell, TX",
                          websiteUrl: null,
                        },
                      ]),
                    },
                  ],
                },
                groundingMetadata: {
                  groundingChunks: [],
                  webSearchQueries: [],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url === "https://www.coppelltx.gov/177/Library") {
        expect(init?.method).toBe("HEAD");
        return new Response(null, { status: 200 });
      }

      if (url === "https://fake-broken-404.example.com/") {
        expect(init?.method).toBe("HEAD");
        return new Response(null, { status: 404 });
      }

      return new Response("Not Found", { status: 404 });
    });

    const results = await discoverRealPoisWithGeminiSearch(db, 32.9546, -97.015, {
      locationLabel: "Coppell, TX",
      apiKey: "test-gemini-key",
      fetchImpl: fetchMock,
      now,
    });

    // Only the live HTTP 200 venue is kept and cached; 404 and null-URL venues are rejected
    expect(results).toHaveLength(1);
    expect(results[0]?.name).toBe("Cozby Library and Community Commons");
    expect(results[0]?.websiteUrl).toBe("https://www.coppelltx.gov/177/Library");
    expect(results[0]?.source).toBe("gemini_search");

    // Verify Gemini call sent temperature: 1.0
    const geminiCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("generativelanguage.googleapis.com")
    );
    const geminiBody = JSON.parse(String(geminiCall?.[1]?.body ?? "{}")) as {
      generationConfig?: { temperature?: number };
    };
    expect(geminiBody.generationConfig?.temperature).toBe(1.0);
  });

  it("verifyLiveWebsiteUrl validates http/https URLs, retries GET on 405/403, and rejects 404 or unsafe protocols", async () => {
    expect(await verifyLiveWebsiteUrl("javascript:alert(1)")).toBe(false);
    expect(await verifyLiveWebsiteUrl("not-a-url")).toBe(false);

    const head200 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }));
    expect(await verifyLiveWebsiteUrl("https://example.org/kids", head200)).toBe(true);
    expect(head200).toHaveBeenCalledTimes(1);
    expect(head200.mock.calls[0]?.[1]?.method).toBe("HEAD");

    const head405ThenGet200 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    expect(
      await verifyLiveWebsiteUrl("https://example.org/library", head405ThenGet200)
    ).toBe(true);
    expect(head405ThenGet200).toHaveBeenCalledTimes(2);
    expect(head405ThenGet200.mock.calls[0]?.[1]?.method).toBe("HEAD");
    expect(head405ThenGet200.mock.calls[1]?.[1]?.method).toBe("GET");

    const head404 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 404 }));
    expect(await verifyLiveWebsiteUrl("https://example.org/missing", head404)).toBe(
      false
    );
    expect(head404).toHaveBeenCalledTimes(1);
  });
});
