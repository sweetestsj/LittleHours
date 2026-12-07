import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, type DatabaseHandle } from "@/db";
import { placesCache } from "@/db/schema";
import {
  computeAreaKey,
  formatDistanceLabel,
  getNearbyPlaces,
  haversineDistanceMeters,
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

  it("formats walking and driving distance labels", () => {
    expect(formatDistanceLabel(480)).toBe("0.3 mi · 6 min walk");
    expect(formatDistanceLabel(3862)).toBe("2.4 mi · 8 min drive");
  });
});

describe("getNearbyPlaces in mock mode", () => {
  it("generates curated mock outings across all 4 buckets and caches them in SQLite", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const first = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "",
      useOsmFallback: false,
      now,
    });

    expect(first.length).toBeGreaterThanOrEqual(5);
    expect(first.every((p) => p.source === "mock")).toBe(true);
    expect(first.every((p) => typeof p.id === "number" && p.id > 0)).toBe(true);
    expect(first.every((p) => p.googlePlaceId.startsWith("mock:"))).toBe(true);

    const buckets = new Set(first.map((p) => p.suggestedBucket));
    expect(buckets.has("quick")).toBe(true);
    expect(buckets.has("one_hour")).toBe(true);
    expect(buckets.has("two_hours")).toBe(true);
    expect(buckets.has("half_full_day")).toBe(true);

    // Sorted by distance ascending
    for (let i = 1; i < first.length; i += 1) {
      expect(first[i]!.distanceMeters).toBeGreaterThanOrEqual(
        first[i - 1]!.distanceMeters
      );
    }

    expect(first.every((p) => Boolean(p.mapsUrl?.startsWith("https://www.google.com/maps/search/?api=1&query=")))).toBe(true);

    // Second call within TTL reads from SQLite cache and recalculates distance
    const second = await getNearbyPlaces(db, 37.773, -122.418, {
      apiKey: "",
      useOsmFallback: false,
      now: now + 60_000,
    });

    expect(second.length).toBe(first.length);
    expect(second.every((p) => p.source === "cache")).toBe(true);
    expect(second.every((p) => Boolean(p.mapsUrl?.startsWith("https://www.google.com/maps/search/?api=1&query=")))).toBe(true);
    expect(second.map((p) => p.googlePlaceId).sort()).toEqual(
      first.map((p) => p.googlePlaceId).sort()
    );
  });
});

describe("getNearbyPlaces with OpenStreetMap Overpass API", () => {
  it("queries Overpass when Google key is unset, caches OSM places, and serves cache on 2nd call", async () => {
    const { db } = createTestDb();
    const now = 1_700_000_000_000;

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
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
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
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

    // Verify Overpass request
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const cachedLibrary = second.find((p) => p.category === "library");
    expect(cachedLibrary?.websiteUrl).toBe("https://library.cityofpaloalto.org/");
    expect(cachedLibrary?.mapsUrl).toBe(library?.mapsUrl);
  });

  it("falls back gracefully to location-grounded mock places when Overpass fails or times out", async () => {
    const { db } = createTestDb();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("Aborted", "AbortError"));

    const places = await getNearbyPlaces(db, 37.4419, -122.143, {
      apiKey: "",
      fetchImpl: fetchMock,
      locationLabel: "Palo Alto",
      now: 1_700_000_000_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(places.length).toBeGreaterThanOrEqual(5);
    expect(places.every((p) => p.source === "mock")).toBe(true);
    expect(places.every((p) => p.googlePlaceId.startsWith("mock:"))).toBe(true);
    expect(places.some((p) => p.name === "Palo Alto Neighborhood Playground")).toBe(true);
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

  it("falls back gracefully to mock outings on HTTP 500", async () => {
    const { db } = createTestDb();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Internal Server Error", { status: 500 }));

    const places = await getNearbyPlaces(db, 37.7749, -122.4194, {
      apiKey: "test-google-key",
      fetchImpl: fetchMock,
      now: 1_700_000_000_000,
    });

    expect(places.length).toBeGreaterThanOrEqual(5);
    expect(places.every((p) => p.source === "mock")).toBe(true);
    expect(places.every((p) => p.googlePlaceId.startsWith("mock:"))).toBe(true);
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
