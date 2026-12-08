import type { ActivitySetting, EnergyLevel, TimeBucket } from "@/db/schema";

export type WeatherCondition = "sunny" | "mild" | "rainy" | "cold" | "hot";

export interface WeatherSnapshot {
  temperatureF: number;
  temperatureC: number;
  apparentTemperatureF: number;
  precipitationMm: number;
  windSpeedMph: number;
  weatherCode: number;
  condition: WeatherCondition;
  summary: string;
  outdoorFriendly: boolean;
  advisory: string | null;
  fetchedAt: number;
  source: "open-meteo" | "fallback";
}

export const PLACE_CATEGORIES = [
  "playground",
  "library",
  "park",
  "museum",
  "indoor_play",
  "aquarium_zoo",
] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export type Locale = "en" | "ko";

export interface RecommendationLink {
  label: string;
  url: string;
  kind: "maps" | "website" | "search";
}

export interface LocalPlace {
  id: number | null;
  googlePlaceId: string;
  name: string;
  category: PlaceCategory;
  address: string | null;
  lat: number;
  lng: number;
  distanceMeters: number;
  distanceLabel: string;
  rating: number | null;
  userRatingCount: number | null;
  isOpenNow: boolean | null;
  openStatusLabel: string;
  suggestedBucket: TimeBucket;
  isOutdoor: boolean;
  websiteUrl?: string | null;
  mapsUrl?: string | null;
  source: "google_places" | "osm" | "gemini_search" | "cache" | "mock";
}

export type TimeOfDay =
  | "early_morning"
  | "morning"
  | "midday"
  | "afternoon"
  | "evening";

export interface RecommendationItem {
  id: string;
  sourceType: "generic" | "place" | "custom";
  activityId: number | null;
  placeCacheId: number | null;
  title: string;
  description: string;
  whyItFits: string;
  timeBucket: TimeBucket;
  setting: ActivitySetting;
  energyLevel: EnergyLevel;
  prepMinutes: number;
  materials: string[];
  tags: string[];
  distanceLabel?: string;
  openStatusLabel?: string;
  isOpenNow?: boolean | null;
  address?: string | null;
  links?: RecommendationLink[];
  score: number;
}

export interface ChildProfileView {
  id: number;
  name: string;
  birthdate: string;
  ageMonths: number;
  ageLabel: string;
  notes: string | null;
}

export interface RecommendationResponse {
  sessionId: number;
  child: ChildProfileView;
  context: {
    timeOfDay: TimeOfDay;
    timeOfDayLabel: string;
    localTimeLabel: string;
    lat: number;
    lng: number;
    locationLabel: string;
    weather: WeatherSnapshot;
  };
  locale: Locale;
  refinementPrompt: string | null;
  provider: string;
  providerNote?: string | null;
  preferenceSummary: string | null;
  buckets: Record<TimeBucket, RecommendationItem[]>;
}
