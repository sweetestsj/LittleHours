import type { Locale } from "@/lib/types";

export interface GeocodedLocation {
  name: string;
  label: string;
  lat: number;
  lng: number;
  country?: string;
  admin1?: string;
}

const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const USER_AGENT = "LittleHours/0.1 (parent-helper-pwa)";
const REVERSE_TIMEOUT_MS = 3_500;
const SEARCH_TIMEOUT_MS = 4_000;
const REVERSE_CACHE_TTL_MS = 30 * 60 * 1000;

interface ReverseCacheEntry {
  label: string;
  expiresAt: number;
}

const reverseGeocodeCache = new Map<string, ReverseCacheEntry>();

const US_STATE_ABBREVIATIONS: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

interface NominatimAddress {
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  borough?: string;
  city_district?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  state?: string;
  "ISO3166-2-lvl4"?: string;
  country?: string;
  country_code?: string;
}

interface NominatimReverseResponse {
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
}

interface OpenMeteoGeocodeItem {
  name?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  country_code?: string;
  admin1?: string;
}

interface OpenMeteoGeocodeResponse {
  results?: OpenMeteoGeocodeItem[];
}

function buildReverseCacheKey(lat: number, lng: number, locale: Locale): string {
  const normLat = Number(lat.toFixed(2)) === 0 ? 0 : Number(lat.toFixed(2));
  const normLng = Number(lng.toFixed(2)) === 0 ? 0 : Number(lng.toFixed(2));
  return `${normLat.toFixed(2)},${normLng.toFixed(2)},${locale}`;
}

function formatUsState(address: NominatimAddress): string | null {
  const iso = address["ISO3166-2-lvl4"]?.trim().toUpperCase();
  if (iso && /^US-[A-Z]{2}$/.test(iso)) {
    return iso.slice(3);
  }
  const state = address.state?.trim();
  if (!state) return null;
  if (/^[A-Z]{2}$/.test(state)) return state;
  return US_STATE_ABBREVIATIONS[state.toLowerCase()] ?? state;
}

function extractReverseLabel(data: NominatimReverseResponse): string | null {
  const addr = data.address;
  if (addr) {
    const subLocality =
      addr.suburb?.trim() ||
      addr.neighbourhood?.trim() ||
      addr.borough?.trim() ||
      addr.city_district?.trim() ||
      addr.quarter?.trim() ||
      null;

    const cityLocality =
      addr.city?.trim() ||
      addr.town?.trim() ||
      addr.village?.trim() ||
      addr.municipality?.trim() ||
      null;

    const primary = subLocality || cityLocality || addr.county?.trim() || null;

    let secondary: string | null = null;
    if (subLocality && cityLocality && subLocality !== cityLocality) {
      secondary = cityLocality;
    } else if (addr.country_code?.toLowerCase() === "us") {
      secondary = formatUsState(addr);
    } else if (addr.state?.trim() && addr.state.trim() !== primary) {
      secondary = addr.state.trim();
    } else if (addr.country?.trim() && addr.country.trim() !== primary) {
      secondary = addr.country.trim();
    }

    if (primary && secondary && primary !== secondary) {
      return `${primary}, ${secondary}`;
    }
    if (primary) {
      return primary;
    }
    if (secondary) {
      return secondary;
    }
  }

  const fallbackName = data.name?.trim();
  if (fallbackName) {
    return fallbackName;
  }

  const displayParts = (data.display_name ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (displayParts.length >= 2) {
    return `${displayParts[0]}, ${displayParts[1]}`;
  }
  return displayParts[0] ?? null;
}

export function clearGeocodeCache(): void {
  reverseGeocodeCache.clear();
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  options?: {
    locale?: Locale;
    fetchImpl?: typeof fetch;
    now?: number;
  }
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const locale: Locale = options?.locale ?? "en";
  const now = options?.now ?? Date.now();
  const cacheKey = buildReverseCacheKey(lat, lng, locale);

  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.label;
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REVERSE_TIMEOUT_MS);

  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      lat: String(lat),
      lon: String(lng),
      zoom: "13",
      "accept-language": locale,
    });

    const response = await fetchImpl(`${NOMINATIM_REVERSE_URL}?${params.toString()}`, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as NominatimReverseResponse;
    const label = extractReverseLabel(data);
    if (!label) {
      return null;
    }

    reverseGeocodeCache.set(cacheKey, {
      label,
      expiresAt: now + REVERSE_CACHE_TTL_MS,
    });

    return label;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildSearchLocationLabel(item: OpenMeteoGeocodeItem, name: string): string {
  const parts: string[] = [name];
  const admin1 = item.admin1?.trim();
  const countryCode = item.country_code?.trim().toUpperCase();
  const country = item.country?.trim();

  if (admin1 && admin1.toLowerCase() !== name.toLowerCase()) {
    parts.push(admin1);
  }

  const countryDisplay = countryCode === "US" ? "US" : country || countryCode;
  if (
    countryDisplay &&
    !parts.some((p) => p.toLowerCase() === countryDisplay.toLowerCase())
  ) {
    parts.push(countryDisplay);
  }

  return parts.join(", ");
}

export async function searchLocations(
  query: string,
  options?: {
    locale?: Locale;
    fetchImpl?: typeof fetch;
    count?: number;
  }
): Promise<GeocodedLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const locale: Locale = options?.locale ?? "en";
  const count = Math.min(20, Math.max(1, Math.round(options?.count ?? 6)));
  const fetchImpl = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);

  try {
    const params = new URLSearchParams({
      name: trimmed,
      count: String(count),
      language: locale,
      format: "json",
    });

    const response = await fetchImpl(`${OPEN_METEO_GEOCODE_URL}?${params.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as OpenMeteoGeocodeResponse;
    const rawResults = Array.isArray(data.results) ? data.results : [];
    const mapped: GeocodedLocation[] = [];

    for (const item of rawResults) {
      const name = item.name?.trim();
      if (
        !name ||
        typeof item.latitude !== "number" ||
        typeof item.longitude !== "number" ||
        !Number.isFinite(item.latitude) ||
        !Number.isFinite(item.longitude)
      ) {
        continue;
      }

      const location: GeocodedLocation = {
        name,
        label: buildSearchLocationLabel(item, name),
        lat: item.latitude,
        lng: item.longitude,
      };

      if (item.country?.trim()) {
        location.country = item.country.trim();
      }
      if (item.admin1?.trim()) {
        location.admin1 = item.admin1.trim();
      }

      mapped.push(location);
    }

    return mapped;
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}
