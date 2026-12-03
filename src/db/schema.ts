import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const TIME_BUCKETS = [
  "quick",
  "one_hour",
  "two_hours",
  "half_full_day",
] as const;

export type TimeBucket = (typeof TIME_BUCKETS)[number];

export interface TimeBucketMeta {
  id: TimeBucket;
  label: string;
  durationRange: string;
  shortLabel: string;
}

export const TIME_BUCKET_META: Record<TimeBucket, TimeBucketMeta> = {
  quick: {
    id: "quick",
    label: "Quick",
    durationRange: "15–30 min",
    shortLabel: "15–30 min",
  },
  one_hour: {
    id: "one_hour",
    label: "1 Hour",
    durationRange: "45–75 min",
    shortLabel: "45–75 min",
  },
  two_hours: {
    id: "two_hours",
    label: "2 Hours",
    durationRange: "1.5–2.5 hrs",
    shortLabel: "1.5–2.5 hrs",
  },
  half_full_day: {
    id: "half_full_day",
    label: "Half / Full Day",
    durationRange: "3+ hrs",
    shortLabel: "3+ hrs",
  },
};

export const ACTIVITY_SETTINGS = ["indoor", "outdoor", "either"] as const;
export type ActivitySetting = (typeof ACTIVITY_SETTINGS)[number];

export const ENERGY_LEVELS = ["calm", "moderate", "active"] as const;
export type EnergyLevel = (typeof ENERGY_LEVELS)[number];

export const HISTORY_SOURCE_TYPES = ["generic", "place", "custom"] as const;
export type HistorySourceType = (typeof HISTORY_SOURCE_TYPES)[number];

export const children = sqliteTable("children", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  birthdate: text("birthdate").notNull(), // ISO YYYY-MM-DD
  notes: text("notes"),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer("updated_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const activities = sqliteTable("activities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  whyItFits: text("why_it_fits").notNull(),
  timeBucket: text("time_bucket", { enum: TIME_BUCKETS }).notNull(),
  minAgeMonths: integer("min_age_months").notNull(),
  maxAgeMonths: integer("max_age_months").notNull(),
  setting: text("setting", { enum: ACTIVITY_SETTINGS }).notNull(),
  energyLevel: text("energy_level", { enum: ENERGY_LEVELS }).notNull(),
  prepMinutes: integer("prep_minutes").notNull().default(0),
  materialsJson: text("materials_json").notNull().default("[]"),
  weatherFitJson: text("weather_fit_json").notNull().default("[]"),
  tagsJson: text("tags_json").notNull().default("[]"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const placesCache = sqliteTable(
  "places_cache",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    areaKey: text("area_key").notNull(),
    category: text("category").notNull(),
    googlePlaceId: text("google_place_id").notNull().unique(),
    name: text("name").notNull(),
    address: text("address"),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    rating: real("rating"),
    userRatingCount: integer("user_rating_count"),
    openingHoursJson: text("opening_hours_json"),
    isOpenNow: integer("is_open_now", { mode: "boolean" }),
    distanceMeters: integer("distance_meters"),
    rawPayloadJson: text("raw_payload_json"),
    fetchedAt: integer("fetched_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    index("places_cache_area_category_idx").on(table.areaKey, table.category),
  ]
);

export const recommendationSessions = sqliteTable("recommendation_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  childId: integer("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),
  childAgeMonths: integer("child_age_months").notNull(),
  timeOfDay: text("time_of_day").notNull(),
  lat: real("lat"),
  lng: real("lng"),
  weatherJson: text("weather_json"),
  refinementPrompt: text("refinement_prompt"),
  preferenceSummarySnapshot: text("preference_summary_snapshot"),
  provider: text("provider").notNull().default("fallback"),
  resultsJson: text("results_json").notNull(),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const activityHistory = sqliteTable("activity_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  childId: integer("child_id")
    .notNull()
    .references(() => children.id, { onDelete: "cascade" }),
  sessionId: integer("session_id").references(() => recommendationSessions.id, {
    onDelete: "set null",
  }),
  sourceType: text("source_type", { enum: HISTORY_SOURCE_TYPES }).notNull(),
  activityId: integer("activity_id").references(() => activities.id, {
    onDelete: "set null",
  }),
  placeCacheId: integer("place_cache_id").references(() => placesCache.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  timeBucket: text("time_bucket", { enum: TIME_BUCKETS }).notNull(),
  rating: integer("rating"), // 1 (Red) to 5 (Green), nullable
  note: text("note"),
  completedAt: integer("completed_at"),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const preferenceSummaries = sqliteTable("preference_summaries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  childId: integer("child_id")
    .notNull()
    .unique()
    .references(() => children.id, { onDelete: "cascade" }),
  summaryText: text("summary_text").notNull(),
  topTagsJson: text("top_tags_json").notNull().default("[]"),
  avoidTagsJson: text("avoid_tags_json").notNull().default("[]"),
  ratedCount: integer("rated_count").notNull().default(0),
  updatedAt: integer("updated_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export type Child = typeof children.$inferSelect;
export type NewChild = typeof children.$inferInsert;

export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;

export type PlaceCache = typeof placesCache.$inferSelect;
export type NewPlaceCache = typeof placesCache.$inferInsert;

export type RecommendationSession = typeof recommendationSessions.$inferSelect;
export type NewRecommendationSession =
  typeof recommendationSessions.$inferInsert;

export type ActivityHistoryItem = typeof activityHistory.$inferSelect;
export type NewActivityHistoryItem = typeof activityHistory.$inferInsert;

export type PreferenceSummary = typeof preferenceSummaries.$inferSelect;
export type NewPreferenceSummary = typeof preferenceSummaries.$inferInsert;
