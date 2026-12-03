import { and, eq, gt } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { placesCache, type PlaceCache, type TimeBucket } from "@/db/schema";
import { PLACE_CATEGORIES, type LocalPlace, type PlaceCategory } from "@/lib/types";

const GOOGLE_PLACES_NEARBY_URL = "https://places.googleapis.com/v1/places:searchNearby";
const GOOGLE_PLACES_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours",
  "places.types",
].join(",");

const PLACES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PLACES_TIMEOUT_MS = 5_000;
const EARTH_RADIUS_METERS = 6_371_000;

interface CategoryQuerySpec {
  category: PlaceCategory;
  includedTypes: string[];
  radiusMeters: number;
  maxResultCount: number;
}

const GOOGLE_CATEGORY_QUERIES: CategoryQuerySpec[] = [
  {
    category: "playground",
    includedTypes: ["playground"],
    radiusMeters: 4_000,
    maxResultCount: 4,
  },
  {
    category: "library",
    includedTypes: ["library"],
    radiusMeters: 5_000,
    maxResultCount: 3,
  },
  {
    category: "park",
    includedTypes: ["park"],
    radiusMeters: 5_000,
    maxResultCount: 4,
  },
  {
    category: "museum",
    includedTypes: ["museum"],
    radiusMeters: 10_000,
    maxResultCount: 3,
  },
  {
    category: "aquarium_zoo",
    includedTypes: ["aquarium", "zoo"],
    radiusMeters: 15_000,
    maxResultCount: 3,
  },
];

interface GooglePlaceResult {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
  types?: string[];
}

interface GooglePlacesNearbyResponse {
  places?: GooglePlaceResult[];
}

interface NormalizedPlaceCandidate {
  googlePlaceId: string;
  category: PlaceCategory;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  rating: number | null;
  userRatingCount: number | null;
  openingHoursJson: string | null;
  isOpenNow: boolean | null;
  rawPayloadJson: string | null;
}

export function computeAreaKey(lat: number, lng: number): string {
  const normLat = Number(lat.toFixed(2)) === 0 ? 0 : Number(lat.toFixed(2));
  const normLng = Number(lng.toFixed(2)) === 0 ? 0 : Number(lng.toFixed(2));
  return `${normLat.toFixed(2)},${normLng.toFixed(2)}`;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function formatDistanceLabel(meters: number): string {
  const safeMeters = Math.max(0, meters);
  const rawMiles = safeMeters / 1609.344;
  const displayMiles = Math.max(0.1, Math.round(rawMiles * 10) / 10).toFixed(1);

  if (safeMeters <= 1600) {
    const walkMins = Math.max(1, Math.round(safeMeters / 80));
    return `${displayMiles} mi · ${walkMins} min walk`;
  }

  const driveMins = Math.max(3, Math.round(safeMeters / 480));
  return `${displayMiles} mi · ${driveMins} min drive`;
}

function isPlaceCategory(value: string): value is PlaceCategory {
  return (PLACE_CATEGORIES as readonly string[]).includes(value);
}

function toPlaceCategory(value: string): PlaceCategory {
  return isPlaceCategory(value) ? value : "park";
}

function isOutdoorCategory(category: PlaceCategory): boolean {
  return category === "playground" || category === "park" || category === "aquarium_zoo";
}

function suggestTimeBucket(category: PlaceCategory, distanceMeters: number): TimeBucket {
  switch (category) {
    case "playground":
      return distanceMeters <= 800 ? "quick" : "one_hour";
    case "library":
    case "indoor_play":
      return "one_hour";
    case "park":
      return "two_hours";
    case "museum":
      return distanceMeters > 3_500 ? "half_full_day" : "two_hours";
    case "aquarium_zoo":
      return "half_full_day";
  }
}

function formatOpenStatusLabel(isOpenNow: boolean | null): string {
  if (isOpenNow === true) {
    return "Open now";
  }
  if (isOpenNow === false) {
    return "Closed now";
  }
  return "Hours unavailable";
}

function mapCacheRowToLocalPlace(
  row: PlaceCache,
  originLat: number,
  originLng: number,
  source: LocalPlace["source"]
): LocalPlace {
  const category = toPlaceCategory(row.category);
  const distanceMeters = haversineDistanceMeters(originLat, originLng, row.lat, row.lng);

  return {
    id: row.id,
    googlePlaceId: row.googlePlaceId,
    name: row.name,
    category,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    distanceMeters,
    distanceLabel: formatDistanceLabel(distanceMeters),
    rating: row.rating,
    userRatingCount: row.userRatingCount,
    isOpenNow: row.isOpenNow,
    openStatusLabel: formatOpenStatusLabel(row.isOpenNow),
    suggestedBucket: suggestTimeBucket(category, distanceMeters),
    isOutdoor: isOutdoorCategory(category),
    source,
  };
}

function buildMockPlaces(lat: number, lng: number, areaKey: string): NormalizedPlaceCandidate[] {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const offset = (northMeters: number, eastMeters: number) => ({
    lat: Number((lat + northMeters / 111_320).toFixed(6)),
    lng: Number((lng + eastMeters / (111_320 * cosLat)).toFixed(6)),
  });

  const defs: Array<{
    slug: string;
    name: string;
    category: PlaceCategory;
    address: string;
    northMeters: number;
    eastMeters: number;
    rating: number;
    userRatingCount: number;
    isOpenNow: boolean;
  }> = [
    {
      slug: "sunnybrook-playground",
      name: "Sunnybrook Neighborhood Playground",
      category: "playground",
      address: "210 Sunnybrook Ln",
      northMeters: 280,
      eastMeters: 220,
      rating: 4.7,
      userRatingCount: 142,
      isOpenNow: true,
    },
    {
      slug: "maple-childrens-library",
      name: "Maple Street Public Library — Children's Room",
      category: "library",
      address: "415 Maple St",
      northMeters: 700,
      eastMeters: -550,
      rating: 4.8,
      userRatingCount: 286,
      isOpenNow: true,
    },
    {
      slug: "little-sprouts-play-cafe",
      name: "Little Sprouts Indoor Play Café",
      category: "indoor_play",
      address: "880 Cedar Ave",
      northMeters: -950,
      eastMeters: 900,
      rating: 4.6,
      userRatingCount: 194,
      isOpenNow: true,
    },
    {
      slug: "oakridge-splash-playground",
      name: "Oakridge Tot Lot & Splash Pad",
      category: "playground",
      address: "640 Oakridge Dr",
      northMeters: -1_100,
      eastMeters: -650,
      rating: 4.5,
      userRatingCount: 118,
      isOpenNow: true,
    },
    {
      slug: "meadowlark-botanical-park",
      name: "Meadowlark Botanical Park & Duck Pond",
      category: "park",
      address: "1200 Parkside Blvd",
      northMeters: 1_750,
      eastMeters: 1_250,
      rating: 4.8,
      userRatingCount: 530,
      isOpenNow: true,
    },
    {
      slug: "childrens-discovery-museum",
      name: "Children's Discovery Museum",
      category: "museum",
      address: "2450 Heritage Way",
      northMeters: 3_100,
      eastMeters: -2_600,
      rating: 4.9,
      userRatingCount: 1_120,
      isOpenNow: true,
    },
    {
      slug: "harborview-aquarium-zoo",
      name: "Harborview Family Aquarium & Zoo",
      category: "aquarium_zoo",
      address: "3900 Bayfront Pkwy",
      northMeters: -3_900,
      eastMeters: 3_800,
      rating: 4.7,
      userRatingCount: 2_340,
      isOpenNow: true,
    },
  ];

  return defs.map((def) => {
    const coords = offset(def.northMeters, def.eastMeters);
    return {
      googlePlaceId: `mock:${areaKey}:${def.slug}`,
      category: def.category,
      name: def.name,
      address: def.address,
      lat: coords.lat,
      lng: coords.lng,
      rating: def.rating,
      userRatingCount: def.userRatingCount,
      openingHoursJson: null,
      isOpenNow: def.isOpenNow,
      rawPayloadJson: JSON.stringify({ mock: true, slug: def.slug }),
    };
  });
}

async function fetchGooglePlacesForCategory(
  spec: CategoryQuerySpec,
  lat: number,
  lng: number,
  apiKey: string,
  fetchImpl: typeof fetch
): Promise<NormalizedPlaceCandidate[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PLACES_TIMEOUT_MS);

  try {
    const response = await fetchImpl(GOOGLE_PLACES_NEARBY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": GOOGLE_PLACES_FIELD_MASK,
      },
      body: JSON.stringify({
        includedTypes: spec.includedTypes,
        maxResultCount: spec.maxResultCount,
        rankPreference: "DISTANCE",
        locationRestriction: {
          circle: {
            center: {
              latitude: lat,
              longitude: lng,
            },
            radius: spec.radiusMeters,
          },
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as GooglePlacesNearbyResponse;
    const rawPlaces = Array.isArray(data.places) ? data.places : [];
    const results: NormalizedPlaceCandidate[] = [];

    for (const place of rawPlaces) {
      const id = place.id?.trim();
      const name = place.displayName?.text?.trim();
      const pLat = place.location?.latitude;
      const pLng = place.location?.longitude;

      if (!id || !name || typeof pLat !== "number" || typeof pLng !== "number") {
        continue;
      }

      results.push({
        googlePlaceId: id,
        category: spec.category,
        name,
        address: place.formattedAddress ?? null,
        lat: pLat,
        lng: pLng,
        rating: typeof place.rating === "number" ? place.rating : null,
        userRatingCount:
          typeof place.userRatingCount === "number" ? place.userRatingCount : null,
        openingHoursJson: place.currentOpeningHours
          ? JSON.stringify(place.currentOpeningHours)
          : null,
        isOpenNow:
          typeof place.currentOpeningHours?.openNow === "boolean"
            ? place.currentOpeningHours.openNow
            : null,
        rawPayloadJson: JSON.stringify(place),
      });
    }

    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

function upsertCachedPlaces(
  db: AppDatabase,
  areaKey: string,
  originLat: number,
  originLng: number,
  candidates: NormalizedPlaceCandidate[],
  now: number,
  source: LocalPlace["source"]
): LocalPlace[] {
  const expiresAt = now + PLACES_CACHE_TTL_MS;
  const saved: LocalPlace[] = [];

  for (const candidate of candidates) {
    const distanceMeters = haversineDistanceMeters(
      originLat,
      originLng,
      candidate.lat,
      candidate.lng
    );

    const [row] = db
      .insert(placesCache)
      .values({
        areaKey,
        category: candidate.category,
        googlePlaceId: candidate.googlePlaceId,
        name: candidate.name,
        address: candidate.address,
        lat: candidate.lat,
        lng: candidate.lng,
        rating: candidate.rating,
        userRatingCount: candidate.userRatingCount,
        openingHoursJson: candidate.openingHoursJson,
        isOpenNow: candidate.isOpenNow,
        distanceMeters,
        rawPayloadJson: candidate.rawPayloadJson,
        fetchedAt: now,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: placesCache.googlePlaceId,
        set: {
          areaKey,
          category: candidate.category,
          name: candidate.name,
          address: candidate.address,
          lat: candidate.lat,
          lng: candidate.lng,
          rating: candidate.rating,
          userRatingCount: candidate.userRatingCount,
          openingHoursJson: candidate.openingHoursJson,
          isOpenNow: candidate.isOpenNow,
          distanceMeters,
          rawPayloadJson: candidate.rawPayloadJson,
          fetchedAt: now,
          expiresAt,
        },
      })
      .returning()
      .all();

    if (row) {
      saved.push(mapCacheRowToLocalPlace(row, originLat, originLng, source));
    }
  }

  return saved.sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export async function getNearbyPlaces(
  db: AppDatabase,
  lat: number,
  lng: number,
  options?: {
    apiKey?: string;
    fetchImpl?: typeof fetch;
    now?: number;
    forceRefresh?: boolean;
  }
): Promise<LocalPlace[]> {
  const now = options?.now ?? Date.now();
  const areaKey = computeAreaKey(lat, lng);

  if (!options?.forceRefresh) {
    const cachedRows = db
      .select()
      .from(placesCache)
      .where(and(eq(placesCache.areaKey, areaKey), gt(placesCache.expiresAt, now)))
      .all();

    if (cachedRows.length > 0) {
      return cachedRows
        .map((row) => mapCacheRowToLocalPlace(row, lat, lng, "cache"))
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
    }
  }

  const resolvedApiKey =
    (options?.apiKey !== undefined
      ? options.apiKey
      : process.env.GOOGLE_PLACES_API_KEY
    )?.trim() ?? "";

  if (resolvedApiKey.length > 0) {
    const fetchImpl = options?.fetchImpl ?? fetch;
    const settled = await Promise.allSettled(
      GOOGLE_CATEGORY_QUERIES.map((spec) =>
        fetchGooglePlacesForCategory(spec, lat, lng, resolvedApiKey, fetchImpl)
      )
    );

    const deduped = new Map<string, NormalizedPlaceCandidate>();
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        for (const candidate of outcome.value) {
          if (!deduped.has(candidate.googlePlaceId)) {
            deduped.set(candidate.googlePlaceId, candidate);
          }
        }
      }
    }

    if (deduped.size > 0) {
      return upsertCachedPlaces(
        db,
        areaKey,
        lat,
        lng,
        Array.from(deduped.values()),
        now,
        "google_places"
      );
    }
  }

  const mockCandidates = buildMockPlaces(lat, lng, areaKey);
  return upsertCachedPlaces(db, areaKey, lat, lng, mockCandidates, now, "mock");
}
