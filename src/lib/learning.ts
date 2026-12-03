import { desc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  activities,
  activityHistory,
  placesCache,
  preferenceSummaries,
} from "@/db/schema";

const SEVENTY_TWO_HOURS_MS = 72 * 60 * 60 * 1000;

export interface LearningSignals {
  recentActivityIds: Set<number>;
  recentPlaceCacheIds: Set<number>;
  recentTitles: Set<string>;
  activityRatingMap: Map<number, number>;
  placeRatingMap: Map<number, number>;
  boostedTags: string[];
  avoidedTags: string[];
  summaryText: string | null;
}

export interface PreferenceSummaryResult {
  summaryText: string;
  topTags: string[];
  avoidTags: string[];
  ratedCount: number;
}

const PLACE_CATEGORY_TAGS: Record<string, string[]> = {
  playground: ["outdoor", "climbing", "gross-motor", "outings", "playground"],
  library: ["reading", "calm-down", "indoor", "outings", "library"],
  park: ["nature", "outdoor", "outings", "park"],
  museum: ["museum", "indoor", "outings"],
  indoor_play: ["climbing", "active", "indoor", "outings"],
  aquarium_zoo: ["animals", "outings", "water"],
};

const TITLE_KEYWORD_TAGS: Array<[RegExp, string]> = [
  [/\bwater\b|\bsplash\b|\bsink\b|\bpuddle\b|\bbubble/i, "water"],
  [/\btruck|\bcar\b|\btrain|\bvehicle|\bdigger|\btractor/i, "trucks"],
  [/\bsensory|\boats\b|\bplaydough|\bsand\b/i, "sensory"],
  [/\bbook|\blibrary|\bread|\bstory/i, "reading"],
  [/\bmuseum/i, "museum"],
  [/\bpark\b|\btrail|\bnature|\bgarden/i, "nature"],
  [/\bplayground|\bclimb|\bgym/i, "climbing"],
  [/\banimal|\bzoo|\baquarium|\bfarm|\bduck/i, "animals"],
  [/\bcraft|\bpaint|\bart\b|\bchalk|\bmural/i, "art"],
  [/\bmusic|\bsong|\bdrum|\brhythm/i, "music"],
  [/\bkitchen|\bbake|\bmuffin|\bsnack/i, "kitchen"],
];

function safeParseStringArray(jsonStr: string | null | undefined): string[] {
  if (!jsonStr) return [];
  try {
    const parsed: unknown = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);
    }
    return [];
  } catch {
    return [];
  }
}

function inferTagsFromTitle(title: string): string[] {
  const inferred: string[] = [];
  for (const [pattern, tag] of TITLE_KEYWORD_TAGS) {
    if (pattern.test(title)) {
      inferred.push(tag);
    }
  }
  return inferred;
}

function formatTagForDisplay(tag: string): string {
  const displayMap: Record<string, string> = {
    "fine-motor": "fine-motor play",
    "gross-motor": "active movement",
    "pretend-play": "pretend play",
    "calm-down": "calm activities",
    "low-mess": "low-mess play",
    "zero-prep": "zero-prep ideas",
    "zero-mess": "mess-free play",
    "rainy-day": "rainy-day play",
    "practical-life": "kitchen & helper tasks",
    "pre-nap": "pre-nap wind-downs",
    "taste-safe": "taste-safe sensory play",
    sensory: "sensory play",
    water: "water play",
    trucks: "trucks & vehicles",
    reading: "books & storytime",
    nature: "nature walks",
    climbing: "climbing",
    animals: "animals",
    art: "arts & crafts",
    music: "music",
    outings: "outings",
    museum: "museum trips",
  };
  return displayMap[tag] ?? tag.replace(/-/g, " ");
}

interface AnalyzedHistory {
  recentActivityIds: Set<number>;
  recentPlaceCacheIds: Set<number>;
  recentTitles: Set<string>;
  activityRatingMap: Map<number, number>;
  placeRatingMap: Map<number, number>;
  boostedTags: string[];
  avoidedTags: string[];
  ratedCount: number;
  lowRatedTitles: string[];
  highRatedTitles: string[];
}

function analyzeChildHistory(
  db: AppDatabase,
  childId: number,
  now: number
): AnalyzedHistory {
  const rows = db
    .select()
    .from(activityHistory)
    .where(eq(activityHistory.childId, childId))
    .orderBy(desc(activityHistory.createdAt))
    .all();

  const recentCutoff = now - SEVENTY_TWO_HOURS_MS;
  const recentActivityIds = new Set<number>();
  const recentPlaceCacheIds = new Set<number>();
  const recentTitles = new Set<string>();

  const activityRatingsAcc = new Map<number, { sum: number; count: number }>();
  const placeRatingsAcc = new Map<number, { sum: number; count: number }>();

  const activityIdsNeeded = new Set<number>();
  const placeIdsNeeded = new Set<number>();

  let ratedCount = 0;
  const lowRatedTitles: string[] = [];
  const highRatedTitles: string[] = [];

  for (const row of rows) {
    const timestamp = row.completedAt ?? row.createdAt;
    if (timestamp >= recentCutoff) {
      if (row.activityId != null) {
        recentActivityIds.add(row.activityId);
      }
      if (row.placeCacheId != null) {
        recentPlaceCacheIds.add(row.placeCacheId);
      }
      if (row.title.trim()) {
        recentTitles.add(row.title.trim().toLowerCase());
      }
    }

    if (row.activityId != null) {
      activityIdsNeeded.add(row.activityId);
    }
    if (row.placeCacheId != null) {
      placeIdsNeeded.add(row.placeCacheId);
    }

    if (row.rating != null) {
      ratedCount += 1;

      if (row.rating <= 2 && lowRatedTitles.length < 3) {
        lowRatedTitles.push(row.title);
      } else if (row.rating >= 4 && highRatedTitles.length < 3) {
        highRatedTitles.push(row.title);
      }

      if (row.activityId != null) {
        const current = activityRatingsAcc.get(row.activityId) ?? {
          sum: 0,
          count: 0,
        };
        current.sum += row.rating;
        current.count += 1;
        activityRatingsAcc.set(row.activityId, current);
      }

      if (row.placeCacheId != null) {
        const current = placeRatingsAcc.get(row.placeCacheId) ?? {
          sum: 0,
          count: 0,
        };
        current.sum += row.rating;
        current.count += 1;
        placeRatingsAcc.set(row.placeCacheId, current);
      }
    }
  }

  const activityTagsById = new Map<number, string[]>();
  if (activityIdsNeeded.size > 0) {
    const activityRows = db
      .select({ id: activities.id, tagsJson: activities.tagsJson })
      .from(activities)
      .where(inArray(activities.id, Array.from(activityIdsNeeded)))
      .all();

    for (const act of activityRows) {
      activityTagsById.set(act.id, safeParseStringArray(act.tagsJson));
    }
  }

  const placeCategoryById = new Map<number, string>();
  if (placeIdsNeeded.size > 0) {
    const placeRows = db
      .select({ id: placesCache.id, category: placesCache.category })
      .from(placesCache)
      .where(inArray(placesCache.id, Array.from(placeIdsNeeded)))
      .all();

    for (const place of placeRows) {
      placeCategoryById.set(place.id, place.category);
    }
  }

  const tagScores = new Map<string, number>();

  for (const row of rows) {
    if (row.rating == null) continue;

    // 5 -> +2, 4 -> +1, 3 -> 0, 2 -> -1, 1 -> -2
    const delta = row.rating - 3;
    if (delta === 0) continue;

    const tags = new Set<string>();

    if (row.activityId != null) {
      for (const tag of activityTagsById.get(row.activityId) ?? []) {
        tags.add(tag);
      }
    }

    if (row.placeCacheId != null) {
      const category = placeCategoryById.get(row.placeCacheId);
      if (category) {
        for (const tag of PLACE_CATEGORY_TAGS[category] ?? [category]) {
          tags.add(tag);
        }
      }
    }

    if (tags.size === 0) {
      for (const tag of inferTagsFromTitle(row.title)) {
        tags.add(tag);
      }
    }

    for (const tag of tags) {
      tagScores.set(tag, (tagScores.get(tag) ?? 0) + delta);
    }
  }

  const boostedTags = Array.from(tagScores.entries())
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tag]) => tag);

  const avoidedTags = Array.from(tagScores.entries())
    .filter(([, score]) => score < 0)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([tag]) => tag);

  const activityRatingMap = new Map<number, number>();
  for (const [id, acc] of activityRatingsAcc.entries()) {
    activityRatingMap.set(id, acc.sum / acc.count);
  }

  const placeRatingMap = new Map<number, number>();
  for (const [id, acc] of placeRatingsAcc.entries()) {
    placeRatingMap.set(id, acc.sum / acc.count);
  }

  return {
    recentActivityIds,
    recentPlaceCacheIds,
    recentTitles,
    activityRatingMap,
    placeRatingMap,
    boostedTags,
    avoidedTags,
    ratedCount,
    lowRatedTitles,
    highRatedTitles,
  };
}

/**
 * Loads structured learning signals from recent history, ratings, tag affinities,
 * and the stored rolling preference summary for a child.
 */
export function getLearningSignals(
  db: AppDatabase,
  childId: number,
  now: number = Date.now()
): LearningSignals {
  const analyzed = analyzeChildHistory(db, childId, now);

  const summaryRow = db
    .select({ summaryText: preferenceSummaries.summaryText })
    .from(preferenceSummaries)
    .where(eq(preferenceSummaries.childId, childId))
    .get();

  return {
    recentActivityIds: analyzed.recentActivityIds,
    recentPlaceCacheIds: analyzed.recentPlaceCacheIds,
    recentTitles: analyzed.recentTitles,
    activityRatingMap: analyzed.activityRatingMap,
    placeRatingMap: analyzed.placeRatingMap,
    boostedTags: analyzed.boostedTags,
    avoidedTags: analyzed.avoidedTags,
    summaryText: summaryRow?.summaryText ?? null,
  };
}

/**
 * Recomputes a concise, human-readable rolling preference summary from all rated
 * history for a child and upserts it into `preference_summaries`.
 */
export function refreshPreferenceSummary(
  db: AppDatabase,
  childId: number
): PreferenceSummaryResult {
  const now = Date.now();
  const analyzed = analyzeChildHistory(db, childId, now);
  const topTags = analyzed.boostedTags.slice(0, 5);
  const avoidTags = analyzed.avoidedTags.slice(0, 5);
  const ratedCount = analyzed.ratedCount;

  let summaryText: string;

  if (ratedCount === 0) {
    summaryText =
      "No rated outings yet — rate an activity to start personalizing suggestions.";
  } else {
    const noun = ratedCount === 1 ? "rated outing" : "rated outings";
    const parts: string[] = [];

    if (topTags.length > 0) {
      const likes = topTags.slice(0, 3).map(formatTagForDisplay).join(", ");
      parts.push(`loves ${likes}`);
    } else if (analyzed.highRatedTitles.length > 0) {
      parts.push(`enjoyed ${analyzed.highRatedTitles[0]}`);
    }

    if (avoidTags.length > 0) {
      const skips = avoidTags.slice(0, 3).map(formatTagForDisplay).join(", ");
      parts.push(`tends to skip ${skips}`);
    } else if (analyzed.lowRatedTitles.length > 0) {
      parts.push(`less keen on ${analyzed.lowRatedTitles[0]}`);
    }

    if (parts.length > 0) {
      summaryText = `Based on ${ratedCount} ${noun}: ${parts.join("; ")}.`;
    } else {
      summaryText = `Based on ${ratedCount} ${noun}: still learning favorite activity patterns.`;
    }
  }

  db.insert(preferenceSummaries)
    .values({
      childId,
      summaryText,
      topTagsJson: JSON.stringify(topTags),
      avoidTagsJson: JSON.stringify(avoidTags),
      ratedCount,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: preferenceSummaries.childId,
      set: {
        summaryText,
        topTagsJson: JSON.stringify(topTags),
        avoidTagsJson: JSON.stringify(avoidTags),
        ratedCount,
        updatedAt: now,
      },
    })
    .run();

  return {
    summaryText,
    topTags,
    avoidTags,
    ratedCount,
  };
}
