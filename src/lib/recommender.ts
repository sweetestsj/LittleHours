import { z } from "zod";
import {
  TIME_BUCKETS,
  type Activity,
  type ActivitySetting,
  type EnergyLevel,
  type TimeBucket,
} from "@/db/schema";
import type { LearningSignals } from "@/lib/learning";
import type {
  Locale,
  LocalPlace,
  PlaceCategory,
  RecommendationItem,
  TimeOfDay,
  WeatherSnapshot,
} from "@/lib/types";

export interface RefinementConstraints {
  preferCalm: boolean;
  preferActive: boolean;
  indoorOnly: boolean;
  outdoorOnly: boolean;
  noCar: boolean;
  lowPrep: boolean;
  keywords: string[];
}

export interface LlmConfig {
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface RankRecommendationsInput {
  childAgeMonths: number;
  childName: string;
  childNotes?: string | null;
  weather: WeatherSnapshot;
  timeOfDay: TimeOfDay;
  activities: Activity[];
  places: LocalPlace[];
  learning: LearningSignals;
  refinementPrompt?: string | null;
  locale?: Locale;
  locationLabel?: string;
  excludeIds?: string[];
  refreshNonce?: number;
  llmConfig?: LlmConfig;
  fetchImpl?: typeof fetch;
}

export interface RankRecommendationsResult {
  buckets: Record<TimeBucket, RecommendationItem[]>;
  provider: string;
  providerNote: string | null;
}

const MAX_ITEMS_PER_BUCKET = 4;
const WALKING_MAX_METERS = 1600;

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "for",
  "with",
  "without",
  "something",
  "anything",
  "really",
  "very",
  "just",
  "need",
  "want",
  "wants",
  "like",
  "likes",
  "love",
  "loves",
  "loving",
  "today",
  "now",
  "right",
  "please",
  "that",
  "this",
  "some",
  "more",
  "less",
  "he",
  "she",
  "they",
  "him",
  "her",
  "his",
  "our",
  "we",
  "hes",
  "shes",
  "im",
  "dont",
  "cant",
  "wont",
  "not",
  "before",
  "after",
  "into",
  "from",
  "about",
  "have",
  "has",
  "been",
  "being",
  "feeling",
  "feels",
  "super",
  "little",
  "bit",
  "too",
  "much",
  "around",
  "near",
  "here",
  "there",
  "car",
  "indoor",
  "indoors",
  "outdoor",
  "outdoors",
  "inside",
  "outside",
  "cranky",
  "fussy",
  "tired",
  "quiet",
  "quieter",
  "calm",
  "calmer",
  "nap",
  "active",
  "quick",
  "easy",
]);

const DOMAIN_KEYWORD_PATTERNS: Array<[RegExp, string]> = [
  [/\b(water|splash|puddle|sink|bath|bubbles?|pour|pouring|wet)\b/i, "water"],
  [/\b(truck|trucks|car|cars|train|trains|bus|buses|vehicle|digger|tractor)\b/i, "trucks"],
  [/\b(sensory|oats|playdough|sand|messy|squish|scoop)\b/i, "sensory"],
  [/\b(book|books|read|reading|story|storytime|library)\b/i, "reading"],
  [/\b(animal|animals|dog|dogs|duck|ducks|zoo|farm|aquarium|fish|dino|dinosaur)\b/i, "animals"],
  [/\b(nature|park|trail|leaf|leaves|garden|plant|tree|pond)\b/i, "nature"],
  [/\b(climb|climbing|playground|slide|swing|gym|obstacle)\b/i, "climbing"],
  [/\b(art|paint|painting|chalk|crayon|sticker|craft|draw|drawing)\b/i, "art"],
  [/\b(music|song|songs|drum|dance|dancing|rhythm|sing)\b/i, "music"],
  [/\b(kitchen|bake|baking|cook|snack|muffin|banana|food)\b/i, "kitchen"],
  [/\b(picnic|blanket)\b/i, "picnic"],
  [/\b(museum|exhibit)\b/i, "museum"],
  [/\b(library)\b/i, "library"],
  [/\b(playground)\b/i, "playground"],
  [/\b(nap|pre-nap|bedtime|wind[\s-]?down)\b/i, "calm-down"],
  // Korean topic keyword mappings to English activity tags
  [/(?:물놀이|(?<![동식선건음화])물)/, "water"],
  [/(?:트럭|자동차)/, "trucks"],
  [/(?:책|독서|도서관)/, "books"],
  [/(?:책|독서|도서관)/, "reading"],
  [/(?:음악|노래|춤)/, "music"],
  [/(?:그림|미술|색칠|만들기)/, "art"],
  [/(?:블록|레고|쌓기)/, "blocks"],
  [/(?:동물|강아지|공룡|물고기|수족관)/, "animals"],
];

/**
 * Extracts structured parent constraints and topic keywords from free-text
 * prompts like "he's cranky, no car, loves water", "something quieter before nap",
 * or Korean phrases like "보채고 차 없고 물놀이 좋아해".
 */
export function parseRefinementConstraints(
  prompt: string | null | undefined
): RefinementConstraints {
  if (!prompt || !prompt.trim()) {
    return {
      preferCalm: false,
      preferActive: false,
      indoorOnly: false,
      outdoorOnly: false,
      noCar: false,
      lowPrep: false,
      keywords: [],
    };
  }

  const normalized = prompt.trim().toLowerCase();

  const preferCalm =
    /\b(cranky|fussy|tired|overtired|sleepy|quiet|quieter|calm|calmer|chill|gentle|cozy|soothing|meltdown|wind[\s-]?down|nap|before nap|low[\s-]?energy)\b/.test(
      normalized
    ) || /(?:짜증|보채|피곤|졸려|졸리|낮잠|조용|차분)/.test(normalized);

  const preferActive =
    /\b(active|wild|wiggles|wiggly|hyper|energetic|high[\s-]?energy|burn\s+(energy|steam)|run|running|jump|jumping|climb|climbing|bouncy)\b/.test(
      normalized
    ) || /(?:에너지|뛰어|활동|신나|힘\s*빼)/.test(normalized);

  const indoorOnly =
    /\b(indoor|indoors|inside|stay\s+home|at\s+home|home\s+only|stay\s+in|don'?t\s+want\s+to\s+go\s+out|no\s+going\s+out)\b/.test(
      normalized
    ) ||
    /(?:실내|집안|집\s*안|집에서|안에서|추워|추운|비\s*오|비\s*와|비가|비오는|(?<![모수편특])집(?![중합]))/.test(
      normalized
    );

  const outdoorOnly =
    !indoorOnly &&
    (/\b(outdoor|outdoors|outside|fresh\s+air|sunshine|backyard)\b/.test(
      normalized
    ) ||
      /(?:야외|밖|공원|놀이터|산책)/.test(normalized));

  const noCar =
    /\b(no\s+car|without\s+a?\s*car|don'?t\s+have\s+a?\s*car|no\s+driving|don'?t\s+drive|walk(?:ing|able)?\s+only|on\s+foot|stroller\s+only|walking\s+distance)\b/.test(
      normalized
    ) || /(?:차\s*없|도보|걸어서|유모차)/.test(normalized);

  const lowPrep =
    /\b(low[\s-]?prep|no[\s-]?prep|zero[\s-]?prep|quick|easy|simple|minimal|low[\s-]?mess|no[\s-]?mess|exhausted|lazy|cranky|tired)\b/.test(
      normalized
    ) || /(?:간단|준비\s*없|바로|쉽게)/.test(normalized);

  const keywordSet = new Set<string>();

  // Strip negated transport phrases so "no car" / "차 없" does not trigger vehicle keywords
  const keywordSource = normalized
    .replace(
      /\b(no\s+car|without\s+a?\s*car|don'?t\s+have\s+a?\s*car|no\s+driving|don'?t\s+drive)\b/g,
      " "
    )
    .replace(/차\s*없[이으고는]?/g, " ");

  for (const [pattern, canonical] of DOMAIN_KEYWORD_PATTERNS) {
    if (pattern.test(keywordSource)) {
      keywordSet.add(canonical);
    }
  }

  // Also capture specific meaningful words not in stop words
  const tokens = keywordSource
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

  for (const token of tokens) {
    keywordSet.add(token);
  }

  return {
    preferCalm,
    preferActive,
    indoorOnly,
    outdoorOnly,
    noCar,
    lowPrep,
    keywords: Array.from(keywordSet),
  };
}

function safeParseStringArray(jsonStr: string | null | undefined): string[] {
  if (!jsonStr) return [];
  try {
    const parsed: unknown = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean);
    }
    return [];
  } catch {
    return [];
  }
}

interface CandidateMeta {
  item: RecommendationItem;
  distanceMeters: number | null;
  weatherFit: string[];
  minAgeMonths: number;
  maxAgeMonths: number;
  googleRating: number | null;
  placeCategory: PlaceCategory | null;
}

const PLACE_CATEGORY_META: Record<
  PlaceCategory,
  {
    energyLevel: EnergyLevel;
    tags: string[];
    materials: string[];
    descriptionPrefix: string;
    whyPhrase: string;
  }
> = {
  playground: {
    energyLevel: "active",
    tags: ["outings", "outdoor", "climbing", "gross-motor", "playground"],
    materials: ["Water bottle", "Snacks", "Sun hat or light jacket"],
    descriptionPrefix:
      "Neighborhood playground outing for climbing, swinging, and open-ended toddler movement.",
    whyPhrase: "great for burning energy with toddler-friendly climbing",
  },
  library: {
    energyLevel: "calm",
    tags: ["outings", "indoor", "reading", "calm-down", "library"],
    materials: ["Library card", "Tote bag", "Water bottle"],
    descriptionPrefix:
      "Calm local library visit to browse board books, play at the kids' tables, and wind down.",
    whyPhrase: "a calm, climate-controlled spot for board books and gentle play",
  },
  park: {
    energyLevel: "moderate",
    tags: ["outings", "outdoor", "nature", "park", "gross-motor"],
    materials: ["Stroller or carrier", "Picnic blanket", "Snacks & water"],
    descriptionPrefix:
      "Unhurried park stroll with space to toddle on grass, spot birds and dogs, and snack outside.",
    whyPhrase: "wide-open grassy space for unhurried exploring",
  },
  museum: {
    energyLevel: "moderate",
    tags: ["outings", "indoor", "museum", "rainy-day", "language"],
    materials: ["Stroller or carrier", "Snacks & water", "Diaper bag"],
    descriptionPrefix:
      "Hands-on museum outing packed with visual discoveries and safe indoor wandering.",
    whyPhrase: "an engaging indoor outing when you want novelty without weather worries",
  },
  indoor_play: {
    energyLevel: "active",
    tags: ["outings", "indoor", "climbing", "active", "rainy-day", "social"],
    materials: ["Grip socks", "Water bottle", "Snacks"],
    descriptionPrefix:
      "Indoor soft-play space designed for toddlers to climb, tumble, and explore safely.",
    whyPhrase: "built for energetic indoor climbing and safe exploration",
  },
  aquarium_zoo: {
    energyLevel: "moderate",
    tags: ["outings", "animals", "water", "language"],
    materials: ["Stroller", "Packed lunch & snacks", "Water bottles"],
    descriptionPrefix:
      "Animal-watching adventure where toddlers can point, wave, and practice animal sounds.",
    whyPhrase: "packed with animals and movement that captivate toddlers",
  },
};

function placeToCandidate(
  place: LocalPlace,
  childAgeMonths: number
): CandidateMeta {
  const meta = PLACE_CATEGORY_META[place.category] ?? PLACE_CATEGORY_META.park;
  const setting: ActivitySetting = place.isOutdoor ? "outdoor" : "indoor";
  const tags = Array.from(
    new Set([
      ...meta.tags,
      setting,
      place.category.replace(/_/g, "-"),
    ])
  );

  const openBit =
    place.isOpenNow === true
      ? "Currently open"
      : place.isOpenNow === false
        ? "Currently closed"
        : place.openStatusLabel;

  const whyItFits = `${place.distanceLabel} away (${openBit.toLowerCase()}) — ${meta.whyPhrase} for a ${childAgeMonths}-month-old.`;

  const item: RecommendationItem = {
    id: `place:${place.googlePlaceId}`,
    sourceType: "place",
    activityId: null,
    placeCacheId: place.id,
    title: place.name,
    description: place.address
      ? `${meta.descriptionPrefix} Located at ${place.address}.`
      : meta.descriptionPrefix,
    whyItFits,
    timeBucket: place.suggestedBucket,
    setting,
    energyLevel: meta.energyLevel,
    prepMinutes: place.distanceMeters <= 800 ? 5 : 10,
    materials: meta.materials,
    tags,
    distanceLabel: place.distanceLabel,
    openStatusLabel: place.openStatusLabel,
    isOpenNow: place.isOpenNow,
    address: place.address,
    score: 50,
  };

  return {
    item,
    distanceMeters: place.distanceMeters,
    weatherFit: place.isOutdoor
      ? ["sunny", "mild"]
      : ["sunny", "mild", "rainy", "cold", "hot"],
    minAgeMonths: 12,
    maxAgeMonths: 48,
    googleRating: place.rating,
    placeCategory: place.category,
  };
}

function activityToCandidate(activity: Activity): CandidateMeta {
  const materials = safeParseStringArray(activity.materialsJson);
  const tags = safeParseStringArray(activity.tagsJson).map((t) =>
    t.toLowerCase()
  );
  const weatherFit = safeParseStringArray(activity.weatherFitJson).map((w) =>
    w.toLowerCase()
  );

  const item: RecommendationItem = {
    id: `activity:${activity.id}`,
    sourceType: "generic",
    activityId: activity.id,
    placeCacheId: null,
    title: activity.title,
    description: activity.description,
    whyItFits: activity.whyItFits,
    timeBucket: activity.timeBucket,
    setting: activity.setting,
    energyLevel: activity.energyLevel,
    prepMinutes: activity.prepMinutes,
    materials,
    tags,
    score: 50,
  };

  return {
    item,
    distanceMeters: null,
    weatherFit,
    minAgeMonths: activity.minAgeMonths,
    maxAgeMonths: activity.maxAgeMonths,
    googleRating: null,
    placeCategory: null,
  };
}

function matchesKeyword(item: RecommendationItem, keyword: string): boolean {
  const needle = keyword.toLowerCase();
  if (item.tags.some((tag) => tag.toLowerCase().includes(needle))) {
    return true;
  }
  const haystack = `${item.title} ${item.description}`.toLowerCase();
  return haystack.includes(needle);
}

function computeRefreshJitter(id: string, refreshNonce?: number): number {
  if (!refreshNonce || refreshNonce <= 0) return 0;
  const key = `${id}::${refreshNonce}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 9;
}

function scoreCandidate(
  candidate: CandidateMeta,
  input: RankRecommendationsInput,
  constraints: RefinementConstraints,
  excludeIdSet: Set<string>
): number {
  const { item } = candidate;
  const { childAgeMonths, weather, timeOfDay, learning, childNotes } = input;
  let score = 50;

  // 1. Age fit
  if (
    childAgeMonths >= candidate.minAgeMonths &&
    childAgeMonths <= candidate.maxAgeMonths
  ) {
    score += 18;
    const midpoint = (candidate.minAgeMonths + candidate.maxAgeMonths) / 2;
    const halfSpan = Math.max(
      1,
      (candidate.maxAgeMonths - candidate.minAgeMonths) / 2
    );
    const closeness = 1 - Math.abs(childAgeMonths - midpoint) / halfSpan;
    score += Math.round(closeness * 4);
  } else {
    const gap =
      childAgeMonths < candidate.minAgeMonths
        ? candidate.minAgeMonths - childAgeMonths
        : childAgeMonths - candidate.maxAgeMonths;
    score -= gap <= 6 ? 15 : 40;
  }

  // 2. Weather fit
  const isRainyOrUnfriendly =
    !weather.outdoorFriendly || weather.condition === "rainy";
  const hasRainyDayTag = item.tags.includes("rainy-day");

  if (candidate.weatherFit.includes(weather.condition)) {
    score += 10;
  }

  if (isRainyOrUnfriendly) {
    if (item.setting === "outdoor" && !hasRainyDayTag) {
      score -= item.sourceType === "place" ? 50 : 38;
    } else if (item.setting === "indoor") {
      score += 14;
      if (hasRainyDayTag) score += 6;
    } else if (item.setting === "either") {
      score += 6;
    }
  } else if (weather.condition === "hot") {
    if (item.tags.includes("water")) {
      score += 12;
    } else if (item.setting === "indoor") {
      score += 6;
    } else if (item.setting === "outdoor") {
      score -= 8;
    }
  } else if (weather.condition === "cold") {
    if (item.setting === "indoor") {
      score += 8;
    } else if (item.setting === "outdoor") {
      score -= 10;
    }
  } else if (weather.outdoorFriendly) {
    if (item.setting === "outdoor") {
      score += 8;
    }
  }

  // 3. Time of day & place open status
  if (timeOfDay === "early_morning") {
    if (item.energyLevel === "calm" || item.energyLevel === "moderate") {
      score += 6;
    }
    if (item.prepMinutes <= 5) score += 6;
    if (item.sourceType === "place") score -= 6;
  } else if (timeOfDay === "morning") {
    if (item.energyLevel === "active" || item.tags.includes("outings")) {
      score += 6;
    }
  } else if (timeOfDay === "afternoon") {
    if (item.energyLevel === "moderate" || item.energyLevel === "active") {
      score += 4;
    }
  } else if (timeOfDay === "evening") {
    if (item.energyLevel === "calm") score += 16;
    if (item.energyLevel === "active") score -= 12;
    if (item.setting === "indoor") score += 8;
    if (item.prepMinutes <= 5) score += 8;
    if (item.sourceType === "place") score -= 12;
  }

  if (item.sourceType === "place") {
    if (item.isOpenNow === true) {
      if (!(isRainyOrUnfriendly && item.setting === "outdoor")) {
        score += 10;
      }
    } else if (item.isOpenNow === false) {
      score -= 48;
    }

    if (candidate.googleRating != null && candidate.googleRating >= 4.5) {
      score += 5;
    }

    if (candidate.distanceMeters != null && candidate.distanceMeters <= 1200) {
      score += 4;
    }
  }

  // 4. Child notes mild affinity
  if (childNotes && childNotes.trim()) {
    const notesLower = childNotes.toLowerCase();
    let noteBonus = 0;
    for (const tag of item.tags) {
      if (tag.length >= 3 && notesLower.includes(tag.toLowerCase())) {
        noteBonus += 4;
      }
    }
    score += Math.min(noteBonus, 10);
  }

  // 5. Learning loop signals
  const isRecentRepeat =
    (item.activityId != null &&
      learning.recentActivityIds.has(item.activityId)) ||
    (item.placeCacheId != null &&
      learning.recentPlaceCacheIds.has(item.placeCacheId)) ||
    learning.recentTitles.has(item.title.trim().toLowerCase());

  if (isRecentRepeat) {
    score -= 36;
  }

  const historicalRating =
    item.activityId != null
      ? learning.activityRatingMap.get(item.activityId)
      : item.placeCacheId != null
        ? learning.placeRatingMap.get(item.placeCacheId)
        : undefined;

  if (historicalRating != null) {
    if (historicalRating <= 2) {
      score -= historicalRating <= 1.5 ? 38 : 26;
    } else if (historicalRating >= 4) {
      score += historicalRating >= 4.5 ? 16 : 10;
    }
  }

  const boostedSet = new Set(learning.boostedTags.map((t) => t.toLowerCase()));
  const avoidedSet = new Set(learning.avoidedTags.map((t) => t.toLowerCase()));

  let boostDelta = 0;
  let avoidDelta = 0;
  for (const tag of item.tags) {
    const t = tag.toLowerCase();
    if (boostedSet.has(t)) boostDelta += 8;
    if (avoidedSet.has(t)) avoidDelta += 12;
  }
  score += Math.min(boostDelta, 22);
  score -= Math.min(avoidDelta, 30);

  // 6. Free-text refinement constraints
  if (constraints.preferCalm) {
    if (item.energyLevel === "calm") score += 24;
    else if (item.energyLevel === "active") score -= 22;
    if (
      item.tags.includes("calm-down") ||
      item.tags.includes("pre-nap") ||
      item.tags.includes("reading")
    ) {
      score += 8;
    }
  }

  if (constraints.preferActive) {
    if (item.energyLevel === "active") score += 22;
    else if (item.energyLevel === "calm") score -= 14;
  }

  if (constraints.indoorOnly) {
    if (item.setting === "indoor") score += 22;
    else if (item.setting === "either") score += 6;
    else score -= 48;
  }

  if (constraints.outdoorOnly) {
    if (item.setting === "outdoor") score += 22;
    else if (item.setting === "either") score += 6;
    else score -= 38;
  }

  if (constraints.noCar) {
    if (item.sourceType === "place") {
      if (
        candidate.distanceMeters != null &&
        candidate.distanceMeters > WALKING_MAX_METERS
      ) {
        score -= 60;
      } else {
        score += 12;
      }
    } else {
      const isDrivingOuting =
        item.tags.includes("outings") &&
        item.prepMinutes >= 15;
      if (isDrivingOuting) {
        score -= 28;
      } else if (!item.tags.includes("outings")) {
        score += 12;
      }
    }
  }

  if (constraints.lowPrep) {
    if (item.prepMinutes <= 5) score += 14;
    else if (item.prepMinutes >= 15) score -= 14;
  }

  if (constraints.keywords.length > 0) {
    let keywordBonus = 0;
    for (const kw of constraints.keywords) {
      if (matchesKeyword(item, kw)) {
        keywordBonus += 26;
      }
    }
    score += Math.min(keywordBonus, 52);
  }

  // 7. Refresh / Shuffle rotation
  if (excludeIdSet.has(item.id)) {
    score -= 45;
  }
  if (input.refreshNonce && input.refreshNonce > 0) {
    score += computeRefreshJitter(item.id, input.refreshNonce);
  }

  return Math.round(score);
}

function tailorWhyItFitsForRefinement(
  item: RecommendationItem,
  constraints: RefinementConstraints,
  prompt: string | null | undefined
): RecommendationItem {
  if (!prompt || !prompt.trim()) return item;

  const matchedKeywords = constraints.keywords.filter((kw) =>
    matchesKeyword(item, kw)
  );
  const reasons: string[] = [];

  if (matchedKeywords.length > 0) {
    reasons.push(`matches "${matchedKeywords.slice(0, 2).join(" & ")}"`);
  }
  if (constraints.preferCalm && item.energyLevel === "calm") {
    reasons.push("keeps things calm and low-stress");
  }
  if (constraints.noCar && item.sourceType === "generic" && !item.tags.includes("outings")) {
    reasons.push("right at home with no car needed");
  } else if (constraints.noCar && item.sourceType === "place" && item.distanceLabel) {
    reasons.push(`walkable at ${item.distanceLabel}`);
  }

  if (reasons.length === 0) return item;

  const prefix = `Great fit right now (${reasons.join(", ")}). `;
  if (item.whyItFits.startsWith(prefix)) return item;

  return {
    ...item,
    whyItFits: `${prefix}${item.whyItFits}`,
  };
}

function selectBalancedBucketItems(
  candidates: CandidateMeta[],
  constraints: RefinementConstraints,
  weather: WeatherSnapshot
): RecommendationItem[] {
  const sorted = [...candidates].sort((a, b) => {
    if (b.item.score !== a.item.score) return b.item.score - a.item.score;
    return a.item.title.localeCompare(b.item.title);
  });

  if (sorted.length <= MAX_ITEMS_PER_BUCKET) {
    return sorted.map((c) => c.item);
  }

  const chosen = sorted.slice(0, MAX_ITEMS_PER_BUCKET);

  const hasPlace = chosen.some((c) => c.item.sourceType === "place");
  const hasGeneric = chosen.some((c) => c.item.sourceType === "generic");

  // Try to include at least one viable nearby place if feasible
  if (!hasPlace && !constraints.indoorOnly) {
    const isRainyOrUnfriendly =
      !weather.outdoorFriendly || weather.condition === "rainy";
    const bestPlace = sorted.find(
      (c) =>
        c.item.sourceType === "place" &&
        c.item.isOpenNow !== false &&
        c.item.score >= 45 &&
        (!isRainyOrUnfriendly || c.item.setting !== "outdoor") &&
        (!constraints.noCar ||
          (c.distanceMeters != null && c.distanceMeters <= WALKING_MAX_METERS))
    );
    if (bestPlace) {
      chosen[chosen.length - 1] = bestPlace;
    }
  }

  // Always keep at least one at-home / generic option if available
  if (!hasGeneric) {
    const bestGeneric = sorted.find((c) => c.item.sourceType === "generic");
    if (bestGeneric) {
      chosen[chosen.length - 1] = bestGeneric;
    }
  }

  return chosen
    .sort((a, b) => b.item.score - a.item.score)
    .map((c) => c.item);
}

const llmBucketEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160).optional(),
  description: z.string().min(1).max(500).optional(),
  whyItFits: z.string().min(1).max(320).optional(),
});

const llmResponseSchema = z.object({
  buckets: z.object({
    quick: z.array(llmBucketEntrySchema).optional(),
    one_hour: z.array(llmBucketEntrySchema).optional(),
    two_hours: z.array(llmBucketEntrySchema).optional(),
    half_full_day: z.array(llmBucketEntrySchema).optional(),
  }),
});

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function buildLlmPrompt(
  input: RankRecommendationsInput,
  candidatePoolByBucket: Record<TimeBucket, RecommendationItem[]>,
  locale: Locale
): string {
  const compactCandidates: Record<
    TimeBucket,
    Array<{
      id: string;
      title: string;
      description: string;
      sourceType: string;
      setting: string;
      energyLevel: string;
      tags: string[];
      distanceLabel?: string;
      openStatusLabel?: string;
      whyItFits: string;
    }>
  > = {
    quick: [],
    one_hour: [],
    two_hours: [],
    half_full_day: [],
  };

  for (const bucket of TIME_BUCKETS) {
    compactCandidates[bucket] = candidatePoolByBucket[bucket]
      .slice(0, 6)
      .map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        sourceType: item.sourceType,
        setting: item.setting,
        energyLevel: item.energyLevel,
        tags: item.tags,
        distanceLabel: item.distanceLabel,
        openStatusLabel: item.openStatusLabel,
        whyItFits: item.whyItFits,
      }));
  }

  const locationLabel = input.locationLabel?.trim() || "Nearby";
  const isKorean = locale === "ko";

  const languageInstructions = isKorean
    ? [
        `Language (locale=ko): Write natural, warm, parent-friendly Korean for "title", "description", and "whyItFits" on every selected item! Keep place proper names recognizable (you may add natural Korean phrasing around them), and make every "whyItFits" feel tailored to ${input.childName}, ${locationLabel}, the weather, and the parent's request.`,
        `Return STRICT JSON only with shape:`,
        `{"buckets":{"quick":[{"id":"...","title":"...","description":"...","whyItFits":"..."}],"one_hour":[...],"two_hours":[...],"half_full_day":[...]}}`,
      ]
    : [
        `Language (locale=en): Write a warm, concise, personalized 1-sentence "whyItFits" in English tailored to ${input.childName}, ${locationLabel}, the weather, and the live request.`,
        `Return STRICT JSON only with shape:`,
        `{"buckets":{"quick":[{"id":"...","whyItFits":"..."}],"one_hour":[...],"two_hours":[...],"half_full_day":[...]}}`,
      ];

  return [
    `You are LittleHours, a warm, practical toddler activity planner.`,
    `Child: ${input.childName}, age ${input.childAgeMonths} months.${input.childNotes ? ` Notes: ${input.childNotes}` : ""}`,
    `Location: ${locationLabel}.`,
    `Locale: ${locale}.`,
    `Context: timeOfDay=${input.timeOfDay}, weather=${input.weather.summary} (${input.weather.temperatureF}F, outdoorFriendly=${input.weather.outdoorFriendly}).`,
    input.learning.summaryText
      ? `Learned preferences: ${input.learning.summaryText}`
      : `Learned preferences: none yet.`,
    input.refinementPrompt
      ? `Parent live request: "${input.refinementPrompt}"`
      : `Parent live request: none.`,
    input.refreshNonce && input.refreshNonce > 0
      ? `Refresh requested: prioritize fresh variety from the top candidates.`
      : ``,
    `Task: For each of the 4 buckets (quick, one_hour, two_hours, half_full_day), pick and order the best up to 4 candidate IDs from the provided list.`,
    `Only use IDs that exist in that bucket's candidates.`,
    ...languageInstructions,
    `Candidates:`,
    JSON.stringify(compactCandidates),
  ]
    .filter(Boolean)
    .join("\n");
}

async function callLlmProvider(
  provider: "openai" | "anthropic" | "gemini",
  config: LlmConfig,
  prompt: string,
  fetchImpl: typeof fetch
): Promise<string> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new Error("Missing LLM API key");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (provider === "openai") {
      const baseUrl = (config.baseUrl?.trim() || "https://api.openai.com/v1").replace(
        /\/$/,
        ""
      );
      const model = config.model?.trim() || "gpt-4o-mini";
      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You return strict JSON matching the requested schema. No markdown.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`OpenAI API returned ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty OpenAI response");
      return content;
    }

    if (provider === "anthropic") {
      const baseUrl = (
        config.baseUrl?.trim() || "https://api.anthropic.com/v1"
      ).replace(/\/$/, "");
      const model = config.model?.trim() || "claude-3-5-haiku-latest";
      const response = await fetchImpl(`${baseUrl}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1400,
          temperature: 0.4,
          system:
            "You return strict JSON matching the requested schema. No markdown or commentary.",
          messages: [{ role: "user", content: prompt }],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Anthropic API returned ${response.status}`);
      }

      const data = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const textBlock = data.content?.find((c) => c.type === "text")?.text;
      if (!textBlock) throw new Error("Empty Anthropic response");
      return textBlock;
    }

    // gemini
    const baseUrl = (
      config.baseUrl?.trim() || "https://generativelanguage.googleapis.com/v1beta"
    ).replace(/\/$/, "");
    const model = config.model?.trim() || "gemini-2.5-flash";
    const response = await fetchImpl(
      `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: "application/json",
          },
        }),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini API returned ${response.status}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty Gemini response");
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

type ResolvedLlm =
  | {
      provider: "openai" | "anthropic" | "gemini";
      apiKey: string;
      model: string;
      baseUrl?: string;
    }
  | {
      provider: null;
      reason: string;
    };

function resolveLlmConfig(llmConfig?: LlmConfig): ResolvedLlm {
  const explicitApiKey =
    llmConfig?.apiKey?.trim() || process.env.LLM_API_KEY?.trim() || "";
  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    "";
  const rawProvider = (
    llmConfig?.provider ||
    process.env.LLM_PROVIDER ||
    "auto"
  )
    .trim()
    .toLowerCase();
  const modelOverride =
    llmConfig?.model?.trim() || process.env.LLM_MODEL?.trim() || "";
  const baseUrl =
    llmConfig?.baseUrl?.trim() || process.env.LLM_BASE_URL?.trim() || undefined;

  if (rawProvider === "auto") {
    if (geminiKey) {
      return {
        provider: "gemini",
        apiKey: geminiKey,
        model: modelOverride || "gemini-2.5-flash",
        baseUrl,
      };
    }
    if (explicitApiKey) {
      return {
        provider: "openai",
        apiKey: explicitApiKey,
        model: modelOverride || "gpt-4o-mini",
        baseUrl,
      };
    }
    return {
      provider: null,
      reason: "Set GEMINI_API_KEY in .env to enable Gemini AI",
    };
  }

  if (rawProvider === "gemini") {
    const apiKey = explicitApiKey || geminiKey;
    if (!apiKey) {
      return {
        provider: null,
        reason: "Set GEMINI_API_KEY in .env to enable Gemini AI",
      };
    }
    return {
      provider: "gemini",
      apiKey,
      model: modelOverride || "gemini-2.5-flash",
      baseUrl,
    };
  }

  if (rawProvider === "openai") {
    if (!explicitApiKey) {
      return {
        provider: null,
        reason: "Set LLM_API_KEY in .env to enable OpenAI",
      };
    }
    return {
      provider: "openai",
      apiKey: explicitApiKey,
      model: modelOverride || "gpt-4o-mini",
      baseUrl,
    };
  }

  if (rawProvider === "anthropic") {
    if (!explicitApiKey) {
      return {
        provider: null,
        reason: "Set LLM_API_KEY in .env to enable Anthropic",
      };
    }
    return {
      provider: "anthropic",
      apiKey: explicitApiKey,
      model: modelOverride || "claude-3-5-haiku-latest",
      baseUrl,
    };
  }

  return {
    provider: null,
    reason: "Set GEMINI_API_KEY in .env to enable Gemini AI",
  };
}

/**
 * Ranks age-appropriate activities and local places into the 4 time buckets,
 * applying weather, time-of-day, learning-loop, and free-text refinement signals,
 * with optional LLM reranking & personalized copy polish.
 */
export async function rankRecommendations(
  input: RankRecommendationsInput
): Promise<RankRecommendationsResult> {
  const locale: Locale = input.locale ?? "en";
  const constraints = parseRefinementConstraints(input.refinementPrompt);
  const excludeIdSet = new Set(input.excludeIds ?? []);

  const candidatesByBucket: Record<TimeBucket, CandidateMeta[]> = {
    quick: [],
    one_hour: [],
    two_hours: [],
    half_full_day: [],
  };

  for (const activity of input.activities) {
    if (!activity.isActive) continue;
    const candidate = activityToCandidate(activity);
    candidate.item.score = scoreCandidate(
      candidate,
      input,
      constraints,
      excludeIdSet
    );
    candidate.item = tailorWhyItFitsForRefinement(
      candidate.item,
      constraints,
      input.refinementPrompt
    );
    candidatesByBucket[activity.timeBucket].push(candidate);
  }

  for (const place of input.places) {
    const candidate = placeToCandidate(place, input.childAgeMonths);
    candidate.item.score = scoreCandidate(
      candidate,
      input,
      constraints,
      excludeIdSet
    );
    candidate.item = tailorWhyItFitsForRefinement(
      candidate.item,
      constraints,
      input.refinementPrompt
    );
    candidatesByBucket[place.suggestedBucket].push(candidate);
  }

  const deterministicBuckets: Record<TimeBucket, RecommendationItem[]> = {
    quick: selectBalancedBucketItems(
      candidatesByBucket.quick,
      constraints,
      input.weather
    ),
    one_hour: selectBalancedBucketItems(
      candidatesByBucket.one_hour,
      constraints,
      input.weather
    ),
    two_hours: selectBalancedBucketItems(
      candidatesByBucket.two_hours,
      constraints,
      input.weather
    ),
    half_full_day: selectBalancedBucketItems(
      candidatesByBucket.half_full_day,
      constraints,
      input.weather
    ),
  };

  const resolvedLlm = resolveLlmConfig(input.llmConfig);

  if (!resolvedLlm.provider) {
    console.info(
      `[LittleHours LLM] Using local fallback ranker (${resolvedLlm.reason})`
    );
    return {
      buckets: deterministicBuckets,
      provider: "fallback",
      providerNote: resolvedLlm.reason,
    };
  }

  // Build top-6 candidate pool per bucket for LLM rerank
  const poolByBucket: Record<TimeBucket, RecommendationItem[]> = {
    quick: [],
    one_hour: [],
    two_hours: [],
    half_full_day: [],
  };
  for (const bucket of TIME_BUCKETS) {
    poolByBucket[bucket] = [...candidatesByBucket[bucket]]
      .sort((a, b) => b.item.score - a.item.score)
      .slice(0, 6)
      .map((c) => c.item);
  }

  const providerLabel =
    resolvedLlm.provider === "gemini"
      ? `gemini:${resolvedLlm.model}`
      : resolvedLlm.provider;

  console.info(
    `[LittleHours LLM] Calling ${providerLabel} (locale=${locale}, location="${input.locationLabel ?? "Nearby"}")`
  );

  try {
    const prompt = buildLlmPrompt(input, poolByBucket, locale);
    const rawText = await callLlmProvider(
      resolvedLlm.provider,
      {
        provider: resolvedLlm.provider,
        apiKey: resolvedLlm.apiKey,
        model: resolvedLlm.model,
        baseUrl: resolvedLlm.baseUrl,
      },
      prompt,
      input.fetchImpl ?? fetch
    );
    const cleaned = stripJsonCodeFences(rawText);
    const parsedJson: unknown = JSON.parse(cleaned);
    const validated = llmResponseSchema.safeParse(parsedJson);

    if (!validated.success) {
      const note =
        resolvedLlm.provider === "gemini"
          ? "Gemini request failed; using local ranker"
          : `${resolvedLlm.provider} request failed; using local ranker`;
      console.warn(
        `[LittleHours LLM] ${providerLabel} returned invalid schema; falling back to local ranker`
      );
      return {
        buckets: deterministicBuckets,
        provider: "fallback",
        providerNote: note,
      };
    }

    const mergedBuckets: Record<TimeBucket, RecommendationItem[]> = {
      quick: [],
      one_hour: [],
      two_hours: [],
      half_full_day: [],
    };

    for (const bucket of TIME_BUCKETS) {
      const poolMap = new Map(
        poolByBucket[bucket].map((item) => [item.id, item])
      );
      const llmEntries = validated.data.buckets[bucket] ?? [];
      const seen = new Set<string>();
      const selected: RecommendationItem[] = [];

      for (const entry of llmEntries) {
        if (selected.length >= MAX_ITEMS_PER_BUCKET) break;
        const base = poolMap.get(entry.id);
        if (!base || seen.has(entry.id)) continue;
        seen.add(entry.id);
        selected.push({
          ...base,
          title: entry.title?.trim() || base.title,
          description: entry.description?.trim() || base.description,
          whyItFits: entry.whyItFits?.trim() || base.whyItFits,
        });
      }

      // Fill any remaining slots with deterministic items
      for (const fallbackItem of deterministicBuckets[bucket]) {
        if (selected.length >= MAX_ITEMS_PER_BUCKET) break;
        if (seen.has(fallbackItem.id)) continue;
        seen.add(fallbackItem.id);
        selected.push(fallbackItem);
      }

      mergedBuckets[bucket] = selected;
    }

    console.info(
      `[LittleHours LLM] Succeeded via ${providerLabel} (locale=${locale})`
    );

    return {
      buckets: mergedBuckets,
      provider: providerLabel,
      providerNote: null,
    };
  } catch (error) {
    const note =
      resolvedLlm.provider === "gemini"
        ? "Gemini request failed; using local ranker"
        : `${resolvedLlm.provider} request failed; using local ranker`;
    console.warn(`[LittleHours LLM] ${providerLabel} failed:`, error);
    return {
      buckets: deterministicBuckets,
      provider: "fallback",
      providerNote: note,
    };
  }
}
