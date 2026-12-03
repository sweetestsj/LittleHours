import type { TimeOfDay, WeatherCondition, WeatherSnapshot } from "@/lib/types";

const OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const WEATHER_TIMEOUT_MS = 4_500;
const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;

export interface ClassifyWeatherInput {
  temperatureF: number;
  precipitationMm: number;
  windSpeedMph: number;
  weatherCode: number;
}

export interface WeatherClassification {
  condition: WeatherCondition;
  outdoorFriendly: boolean;
  label: string;
  advisory: string | null;
}

interface WeatherCacheEntry {
  snapshot: WeatherSnapshot;
  expiresAt: number;
}

const weatherCache = new Map<string, WeatherCacheEntry>();

function isThunderstormCode(code: number): boolean {
  return code === 95 || code === 96 || code === 99;
}

function isSnowCode(code: number): boolean {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

function isRainOrDrizzleCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
}

function isPrecipitationCode(code: number): boolean {
  return isRainOrDrizzleCode(code) || isSnowCode(code) || isThunderstormCode(code);
}

function describeWmoCode(code: number): string {
  switch (code) {
    case 0:
      return "Clear";
    case 1:
      return "Mainly clear";
    case 2:
      return "Partly cloudy";
    case 3:
      return "Overcast";
    case 45:
    case 48:
      return "Foggy";
    case 51:
    case 53:
    case 55:
      return "Drizzle";
    case 56:
    case 57:
      return "Freezing drizzle";
    case 61:
      return "Light rain";
    case 63:
      return "Rain";
    case 65:
      return "Heavy rain";
    case 66:
    case 67:
      return "Freezing rain";
    case 71:
    case 73:
    case 75:
    case 77:
      return "Snow";
    case 80:
    case 81:
    case 82:
      return "Rain showers";
    case 85:
    case 86:
      return "Snow showers";
    case 95:
    case 96:
    case 99:
      return "Thunderstorm";
    default:
      return "Partly cloudy";
  }
}

export function classifyWeather(input: ClassifyWeatherInput): WeatherClassification {
  const { temperatureF, precipitationMm, windSpeedMph, weatherCode } = input;
  const label = describeWmoCode(weatherCode);

  const isStorm = isThunderstormCode(weatherCode);
  const isPrecip = precipitationMm >= 0.5 || isPrecipitationCode(weatherCode);

  let condition: WeatherCondition;
  if (isPrecip) {
    condition = "rainy";
  } else if (temperatureF >= 84) {
    condition = "hot";
  } else if (temperatureF <= 48) {
    condition = "cold";
  } else if ((weatherCode === 0 || weatherCode === 1) && temperatureF >= 58 && temperatureF <= 83) {
    condition = "sunny";
  } else {
    condition = "mild";
  }

  const outdoorFriendly = !(
    isStorm ||
    precipitationMm >= 2 ||
    windSpeedMph >= 25 ||
    temperatureF <= 38 ||
    temperatureF >= 94
  );

  let advisory: string | null = null;
  if (isStorm) {
    advisory = "Best to stay indoors — thunderstorm nearby";
  } else if (precipitationMm >= 2) {
    advisory = "Best to stay indoors — heavy rain outside";
  } else if (temperatureF >= 94) {
    advisory = "Too hot for outdoor play — seek shade & A/C";
  } else if (temperatureF <= 38) {
    advisory = "Very chilly — keep outdoor trips brief with heavy layers";
  } else if (windSpeedMph >= 25) {
    advisory = "Very windy — indoor play is more comfortable";
  } else if (condition === "rainy") {
    advisory = isSnowCode(weatherCode)
      ? "Pack snow boots, mittens & warm layers"
      : "Pack rain boots & jacket";
  } else if (condition === "hot") {
    advisory = "Bring hats, sunscreen & extra water";
  } else if (condition === "cold") {
    advisory = "Bundle up with warm jackets & layers";
  } else if (condition === "sunny" && temperatureF >= 75) {
    advisory = "Bring hats & extra water";
  } else if (windSpeedMph >= 15) {
    advisory = "Pack a light windbreaker";
  }

  return {
    condition,
    outdoorFriendly,
    label,
    advisory,
  };
}

function toCelsius(fahrenheit: number): number {
  return Math.round((((fahrenheit - 32) * 5) / 9) * 10) / 10;
}

function getWeatherCacheKey(lat: number, lng: number): string {
  const normLat = Number(lat.toFixed(2)) === 0 ? 0 : Number(lat.toFixed(2));
  const normLng = Number(lng.toFixed(2)) === 0 ? 0 : Number(lng.toFixed(2));
  return `${normLat.toFixed(2)},${normLng.toFixed(2)}`;
}

function buildFallbackWeather(now: number): WeatherSnapshot {
  const temperatureF = 68;
  const weatherCode = 2;
  const classified = classifyWeather({
    temperatureF,
    precipitationMm: 0,
    windSpeedMph: 5,
    weatherCode,
  });

  return {
    temperatureF,
    temperatureC: toCelsius(temperatureF),
    apparentTemperatureF: temperatureF,
    precipitationMm: 0,
    windSpeedMph: 5,
    weatherCode,
    condition: classified.condition,
    summary: `${temperatureF}°F · ${classified.label}`,
    outdoorFriendly: classified.outdoorFriendly,
    advisory: classified.advisory,
    fetchedAt: now,
    source: "fallback",
  };
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    precipitation?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
}

export function clearWeatherCache(): void {
  weatherCache.clear();
}

export async function fetchWeather(
  lat: number,
  lng: number,
  options?: { fetchImpl?: typeof fetch; now?: number; bypassCache?: boolean }
): Promise<WeatherSnapshot> {
  const now = options?.now ?? Date.now();
  const cacheKey = getWeatherCacheKey(lat, lng);

  if (!options?.bypassCache) {
    const cached = weatherCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.snapshot;
    }
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const url = new URL(OPEN_METEO_ENDPOINT);
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m"
  );
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("precipitation_unit", "mm");
  url.searchParams.set("timezone", "auto");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), WEATHER_TIMEOUT_MS);

  try {
    const response = await fetchImpl(url.toString(), {
      method: "GET",
      signal: controller.signal,
    });

    if (!response.ok) {
      return buildFallbackWeather(now);
    }

    const data = (await response.json()) as OpenMeteoResponse;
    const current = data.current;
    if (
      !current ||
      typeof current.temperature_2m !== "number" ||
      typeof current.weather_code !== "number"
    ) {
      return buildFallbackWeather(now);
    }

    const temperatureF = Math.round(current.temperature_2m);
    const apparentTemperatureF =
      typeof current.apparent_temperature === "number"
        ? Math.round(current.apparent_temperature)
        : temperatureF;
    const precipitationMm =
      typeof current.precipitation === "number"
        ? Math.max(0, Math.round(current.precipitation * 10) / 10)
        : 0;
    const windSpeedMph =
      typeof current.wind_speed_10m === "number"
        ? Math.max(0, Math.round(current.wind_speed_10m))
        : 0;
    const weatherCode = current.weather_code;

    const classified = classifyWeather({
      temperatureF,
      precipitationMm,
      windSpeedMph,
      weatherCode,
    });

    const snapshot: WeatherSnapshot = {
      temperatureF,
      temperatureC: toCelsius(temperatureF),
      apparentTemperatureF,
      precipitationMm,
      windSpeedMph,
      weatherCode,
      condition: classified.condition,
      summary: `${temperatureF}°F · ${classified.label}`,
      outdoorFriendly: classified.outdoorFriendly,
      advisory: classified.advisory,
      fetchedAt: now,
      source: "open-meteo",
    };

    weatherCache.set(cacheKey, {
      snapshot,
      expiresAt: now + WEATHER_CACHE_TTL_MS,
    });

    return snapshot;
  } catch {
    return buildFallbackWeather(now);
  } finally {
    clearTimeout(timeoutId);
  }
}

export function getTimeOfDay(date: Date = new Date()): {
  timeOfDay: TimeOfDay;
  timeOfDayLabel: string;
  localTimeLabel: string;
} {
  const hour = date.getHours();
  let timeOfDay: TimeOfDay;
  let timeOfDayLabel: string;

  if (hour >= 5 && hour < 8) {
    timeOfDay = "early_morning";
    timeOfDayLabel = "Early Morning";
  } else if (hour >= 8 && hour < 11) {
    timeOfDay = "morning";
    timeOfDayLabel = "Morning";
  } else if (hour >= 11 && hour < 14) {
    timeOfDay = "midday";
    timeOfDayLabel = "Midday";
  } else if (hour >= 14 && hour < 17) {
    timeOfDay = "afternoon";
    timeOfDayLabel = "Afternoon";
  } else {
    timeOfDay = "evening";
    timeOfDayLabel = "Evening";
  }

  const localTimeLabel = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  return {
    timeOfDay,
    timeOfDayLabel,
    localTimeLabel,
  };
}
