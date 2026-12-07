import { and, eq, gt, like } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { placesCache, type PlaceCache, type TimeBucket } from "@/db/schema";
import { PLACE_CATEGORIES, type LocalPlace, type PlaceCategory } from "@/lib/types";

const GOOGLE_PLACES_NEARBY_URL = "https://places.googleapis.com/v1/places:searchNearby";
const OVERPASS_API_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
] as const;
const OSM_USER_AGENT = "LittleHours/0.1 (parent-helper-pwa)";
const GOOGLE_PLACES_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours",
  "places.types",
  "places.websiteUri",
  "places.googleMapsUri",
].join(",");

const PLACES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PLACES_TIMEOUT_MS = 5_000;
const OVERPASS_TIMEOUT_MS = 7_000;
const MAX_OSM_PLACES = 12;
const MAX_OSM_PER_CATEGORY_FIRST_PASS = 3;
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
  websiteUri?: string;
  googleMapsUri?: string;
}

interface GooglePlacesNearbyResponse {
  places?: GooglePlaceResult[];
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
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

function sanitizePlaceUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function buildGooglePlaceIdMapsUrl(name: string, googlePlaceId: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(googlePlaceId)}`;
}

function buildCoordinateAnchoredMapsUrl(
  name: string,
  address: string | null | undefined,
  lat: number,
  lng: number
): string {
  const placeLabel = address?.trim() ? `${name}, ${address.trim()}` : name;
  return `https://www.google.com/maps/place/${encodeURIComponent(placeLabel)}/@${lat.toFixed(6)},${lng.toFixed(6)},17z`;
}

function buildDefaultMapsUrl(input: {
  name: string;
  address?: string | null;
  googlePlaceId?: string;
  isMock?: boolean;
  locationLabel?: string;
  lat: number;
  lng: number;
}): string {
  const placeId = input.googlePlaceId?.trim();
  const isMock = input.isMock || Boolean(placeId?.startsWith("mock:"));

  if (isMock) {
    const query = `${input.name} near ${input.locationLabel?.trim() || `${input.lat.toFixed(3)},${input.lng.toFixed(3)}`}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  if (placeId?.startsWith("osm:")) {
    return buildCoordinateAnchoredMapsUrl(
      input.name,
      input.address,
      input.lat,
      input.lng
    );
  }

  if (placeId) {
    return buildGooglePlaceIdMapsUrl(input.name, placeId);
  }

  return buildCoordinateAnchoredMapsUrl(
    input.name,
    input.address,
    input.lat,
    input.lng
  );
}

function extractUrlsFromRawPayload(row: PlaceCache): {
  websiteUrl: string | null;
  mapsUrl: string;
} {
  let websiteUrl: string | null = null;
  let mapsUrl: string | null = null;
  let isMock = row.googlePlaceId.startsWith("mock:");
  let locationLabel: string | undefined;

  if (row.rawPayloadJson) {
    try {
      const parsed = JSON.parse(row.rawPayloadJson) as Record<string, unknown>;
      if (typeof parsed.websiteUrl === "string") {
        websiteUrl = sanitizePlaceUrl(parsed.websiteUrl);
      } else if (typeof parsed.websiteUri === "string") {
        websiteUrl = sanitizePlaceUrl(parsed.websiteUri);
      }

      if (typeof parsed.mapsUrl === "string") {
        mapsUrl = sanitizePlaceUrl(parsed.mapsUrl);
      } else if (typeof parsed.googleMapsUri === "string") {
        mapsUrl = sanitizePlaceUrl(parsed.googleMapsUri);
      }

      if (parsed.mock === true) {
        isMock = true;
      }
      if (typeof parsed.locationLabel === "string" && parsed.locationLabel.trim()) {
        locationLabel = parsed.locationLabel.trim();
      }
    } catch {
      // Ignore malformed cached payload
    }
  }

  return {
    websiteUrl,
    mapsUrl:
      mapsUrl ??
      buildDefaultMapsUrl({
        name: row.name,
        address: row.address,
        googlePlaceId: row.googlePlaceId,
        isMock,
        locationLabel,
        lat: row.lat,
        lng: row.lng,
      }),
  };
}

function mapCacheRowToLocalPlace(
  row: PlaceCache,
  originLat: number,
  originLng: number,
  source: LocalPlace["source"]
): LocalPlace {
  const category = toPlaceCategory(row.category);
  const distanceMeters = haversineDistanceMeters(originLat, originLng, row.lat, row.lng);
  const { websiteUrl, mapsUrl } = extractUrlsFromRawPayload(row);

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
    websiteUrl,
    mapsUrl,
    source,
  };
}

function buildMockPlaces(
  lat: number,
  lng: number,
  areaKey: string,
  locationLabel?: string
): NormalizedPlaceCandidate[] {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const offset = (northMeters: number, eastMeters: number) => ({
    lat: Number((lat + northMeters / 111_320).toFixed(6)),
    lng: Number((lng + eastMeters / (111_320 * cosLat)).toFixed(6)),
  });

  const cleanLabel = locationLabel?.trim() || "";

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
      name: cleanLabel
        ? `${cleanLabel} Neighborhood Playground`
        : "Sunnybrook Neighborhood Playground",
      category: "playground",
      address: cleanLabel ? `210 Park Ln, ${cleanLabel}` : "210 Sunnybrook Ln",
      northMeters: 280,
      eastMeters: 220,
      rating: 4.7,
      userRatingCount: 142,
      isOpenNow: true,
    },
    {
      slug: "maple-childrens-library",
      name: cleanLabel
        ? `${cleanLabel} Public Library — Children's Room`
        : "Maple Street Public Library — Children's Room",
      category: "library",
      address: cleanLabel ? `415 Library Way, ${cleanLabel}` : "415 Maple St",
      northMeters: 700,
      eastMeters: -550,
      rating: 4.8,
      userRatingCount: 286,
      isOpenNow: true,
    },
    {
      slug: "little-sprouts-play-cafe",
      name: cleanLabel
        ? `${cleanLabel} Indoor Play Café`
        : "Little Sprouts Indoor Play Café",
      category: "indoor_play",
      address: cleanLabel ? `880 Cedar Ave, ${cleanLabel}` : "880 Cedar Ave",
      northMeters: -950,
      eastMeters: 900,
      rating: 4.6,
      userRatingCount: 194,
      isOpenNow: true,
    },
    {
      slug: "oakridge-splash-playground",
      name: cleanLabel
        ? `${cleanLabel} Tot Lot & Splash Pad`
        : "Oakridge Tot Lot & Splash Pad",
      category: "playground",
      address: cleanLabel ? `640 Oakridge Dr, ${cleanLabel}` : "640 Oakridge Dr",
      northMeters: -1_100,
      eastMeters: -650,
      rating: 4.5,
      userRatingCount: 118,
      isOpenNow: true,
    },
    {
      slug: "meadowlark-botanical-park",
      name: cleanLabel
        ? `${cleanLabel} Botanical Park & Duck Pond`
        : "Meadowlark Botanical Park & Duck Pond",
      category: "park",
      address: cleanLabel ? `1200 Parkside Blvd, ${cleanLabel}` : "1200 Parkside Blvd",
      northMeters: 1_750,
      eastMeters: 1_250,
      rating: 4.8,
      userRatingCount: 530,
      isOpenNow: true,
    },
    {
      slug: "childrens-discovery-museum",
      name: cleanLabel
        ? `${cleanLabel} Children's Discovery Museum`
        : "Children's Discovery Museum",
      category: "museum",
      address: cleanLabel ? `2450 Heritage Way, ${cleanLabel}` : "2450 Heritage Way",
      northMeters: 3_100,
      eastMeters: -2_600,
      rating: 4.9,
      userRatingCount: 1_120,
      isOpenNow: true,
    },
    {
      slug: "harborview-aquarium-zoo",
      name: cleanLabel
        ? `${cleanLabel} Family Aquarium & Zoo`
        : "Harborview Family Aquarium & Zoo",
      category: "aquarium_zoo",
      address: cleanLabel ? `3900 Bayfront Pkwy, ${cleanLabel}` : "3900 Bayfront Pkwy",
      northMeters: -3_900,
      eastMeters: 3_800,
      rating: 4.7,
      userRatingCount: 2_340,
      isOpenNow: true,
    },
  ];

  return defs.map((def) => {
    const coords = offset(def.northMeters, def.eastMeters);
    const mapsUrl = buildDefaultMapsUrl({
      name: def.name,
      address: def.address,
      isMock: true,
      locationLabel: cleanLabel,
      lat: coords.lat,
      lng: coords.lng,
    });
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
      rawPayloadJson: JSON.stringify({
        mock: true,
        slug: def.slug,
        locationLabel: cleanLabel || null,
        websiteUrl: null,
        mapsUrl,
      }),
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

      const address = place.formattedAddress ?? null;
      const websiteUrl = sanitizePlaceUrl(place.websiteUri);
      const mapsUrl =
        sanitizePlaceUrl(place.googleMapsUri) ??
        buildDefaultMapsUrl({
          name,
          address,
          googlePlaceId: id,
          lat: pLat,
          lng: pLng,
        });

      results.push({
        googlePlaceId: id,
        category: spec.category,
        name,
        address,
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
        rawPayloadJson: JSON.stringify({
          ...place,
          websiteUrl,
          mapsUrl,
        }),
      });
    }

    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

function classifyOsmCategory(
  tags: Record<string, string | undefined>
): PlaceCategory | null {
  const tourism = tags.tourism?.toLowerCase();
  if (tourism === "zoo" || tourism === "aquarium") {
    return "aquarium_zoo";
  }
  if (tourism === "museum") {
    return "museum";
  }
  if (tags.amenity?.toLowerCase() === "library") {
    return "library";
  }
  if (tags.leisure?.toLowerCase() === "playground") {
    return "playground";
  }
  if (tags.leisure?.toLowerCase() === "park") {
    return "park";
  }
  return null;
}

function buildOsmAddress(tags: Record<string, string | undefined>): string | null {
  const full = tags["addr:full"]?.trim();
  if (full) {
    return full;
  }

  const streetLine = [tags["addr:housenumber"]?.trim(), tags["addr:street"]?.trim()]
    .filter(Boolean)
    .join(" ");
  const locality = tags["addr:city"]?.trim() || tags["addr:suburb"]?.trim() || "";
  const parts = [streetLine, locality].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

function normalizePlaceName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function selectDiverseOsmCandidates(
  candidates: Array<{ candidate: NormalizedPlaceCandidate; distanceMeters: number }>
): NormalizedPlaceCandidate[] {
  const sorted = [...candidates].sort((a, b) => a.distanceMeters - b.distanceMeters);
  const selected: Array<{ candidate: NormalizedPlaceCandidate; distanceMeters: number }> = [];
  const selectedIds = new Set<string>();
  const categoryCounts = new Map<PlaceCategory, number>();

  for (const entry of sorted) {
    if (selected.length >= MAX_OSM_PLACES) break;
    const count = categoryCounts.get(entry.candidate.category) ?? 0;
    if (count < MAX_OSM_PER_CATEGORY_FIRST_PASS) {
      selected.push(entry);
      selectedIds.add(entry.candidate.googlePlaceId);
      categoryCounts.set(entry.candidate.category, count + 1);
    }
  }

  for (const entry of sorted) {
    if (selected.length >= MAX_OSM_PLACES) break;
    if (!selectedIds.has(entry.candidate.googlePlaceId)) {
      selected.push(entry);
      selectedIds.add(entry.candidate.googlePlaceId);
    }
  }

  return selected
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .map((entry) => entry.candidate);
}

async function fetchOsmOverpassPlaces(
  lat: number,
  lng: number,
  fetchImpl: typeof fetch
): Promise<NormalizedPlaceCandidate[]> {
  const overpassQuery = [
    "[out:json][timeout:6];",
    "(",
    `  nwr["leisure"="playground"]["name"](around:3000,${lat},${lng});`,
    `  nwr["leisure"="park"]["name"](around:3500,${lat},${lng});`,
    `  nwr["amenity"="library"]["name"](around:4000,${lat},${lng});`,
    `  nwr["tourism"~"^(museum|zoo|aquarium)$"]["name"](around:6000,${lat},${lng});`,
    ");",
    "out center 40;",
  ].join("\n");

  let data: OverpassResponse | null = null;
  for (const endpoint of OVERPASS_API_URLS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": OSM_USER_AGENT,
          Accept: "application/json",
        },
        body: new URLSearchParams({ data: overpassQuery }).toString(),
        signal: controller.signal,
      });

      if (response.ok) {
        data = (await response.json()) as OverpassResponse;
        break;
      }
    } catch {
      // try next Overpass mirror
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (!data) {
    return [];
  }

  try {
    const elements = Array.isArray(data.elements) ? data.elements : [];

    const byName = new Map<
      string,
      { candidate: NormalizedPlaceCandidate; distanceMeters: number }
    >();

    for (const el of elements) {
      const tags = el.tags;
      const name = tags?.name?.trim();
      if (!tags || !name) {
        continue;
      }

      const elType = el.type?.trim();
      const elId = el.id;
      const pLat = typeof el.lat === "number" ? el.lat : el.center?.lat;
      const pLng = typeof el.lon === "number" ? el.lon : el.center?.lon;

      if (
        !elType ||
        typeof elId !== "number" ||
        typeof pLat !== "number" ||
        typeof pLng !== "number" ||
        !Number.isFinite(pLat) ||
        !Number.isFinite(pLng)
      ) {
        continue;
      }

      const category = classifyOsmCategory(tags);
      if (!category) {
        continue;
      }

      const distanceMeters = haversineDistanceMeters(lat, lng, pLat, pLng);
      const normalizedKey = normalizePlaceName(name);
      const existing = byName.get(normalizedKey);
      if (existing && existing.distanceMeters <= distanceMeters) {
        continue;
      }

      const address = buildOsmAddress(tags);
      const websiteUrl = sanitizePlaceUrl(tags.website ?? tags["contact:website"]);
      const googlePlaceId = `osm:${elType}:${elId}`;
      const mapsUrl = buildDefaultMapsUrl({
        name,
        address,
        googlePlaceId,
        lat: pLat,
        lng: pLng,
      });

      const candidate: NormalizedPlaceCandidate = {
        googlePlaceId,
        category,
        name,
        address,
        lat: pLat,
        lng: pLng,
        rating: null,
        userRatingCount: null,
        openingHoursJson: tags.opening_hours
          ? JSON.stringify({ osmOpeningHours: tags.opening_hours })
          : null,
        isOpenNow: null,
        rawPayloadJson: JSON.stringify({
          ...el,
          websiteUrl,
          mapsUrl,
        }),
      };

      byName.set(normalizedKey, { candidate, distanceMeters });
    }

    return selectDiverseOsmCandidates(Array.from(byName.values()));
  } catch {
    return [];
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
    useOsmFallback?: boolean;
    allowMockFallback?: boolean;
    locationLabel?: string;
  }
): Promise<LocalPlace[]> {
  const now = options?.now ?? Date.now();
  const areaKey = computeAreaKey(lat, lng);
  const allowMockFallback = options?.allowMockFallback === true;

  if (!allowMockFallback) {
    // Purge any previously cached fake mock places so they never pollute real recommendations
    db.delete(placesCache)
      .where(like(placesCache.googlePlaceId, "mock:%"))
      .run();
  }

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

  const fetchImpl = options?.fetchImpl ?? fetch;
  const resolvedApiKey =
    (options?.apiKey !== undefined
      ? options.apiKey
      : process.env.GOOGLE_PLACES_API_KEY
    )?.trim() ?? "";

  if (resolvedApiKey.length > 0) {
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

  if (options?.useOsmFallback !== false) {
    const osmCandidates = await fetchOsmOverpassPlaces(lat, lng, fetchImpl);
    if (osmCandidates.length > 0) {
      return upsertCachedPlaces(db, areaKey, lat, lng, osmCandidates, now, "osm");
    }
  }

  if (!allowMockFallback) {
    return [];
  }

  const mockCandidates = buildMockPlaces(lat, lng, areaKey, options?.locationLabel);
  return upsertCachedPlaces(db, areaKey, lat, lng, mockCandidates, now, "mock");
}
