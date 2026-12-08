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
  RecommendationLink,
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
  excludeTitles?: string[];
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

/**
 * Only permits valid http:// or https:// URLs; rejects javascript:, data:, or malformed strings.
 */
export interface GroundingSource {
  title: string;
  uri: string;
}

const URL_MATCH_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "park",
  "parks",
  "city",
  "home",
  "www",
  "com",
  "org",
  "net",
  "gov",
  "edu",
  "http",
  "https",
  "html",
  "php",
  "index",
  "page",
  "info",
  "official",
  "visit",
  "kids",
  "toddler",
  "toddlers",
  "local",
  "near",
  "nearby",
  "center",
  "public",
  "county",
  "state",
  "walk",
  "play",
  "fun",
  "day",
  "time",
  "out",
  "outing",
  "trip",
  "area",
]);

function normalizeHostname(urlStr: string): string | null {
  try {
    return new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function extractMeaningfulKeywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\uac00-\ud7a3\s]/g, " ")
        .split(/\s+/)
        .filter((tok) => tok.length >= 3 && !URL_MATCH_STOPWORDS.has(tok))
    )
  );
}

/**
 * Resolves a verified website URL without trusting unverified LLM-hallucinated URLs:
 * 1) If knownPlaceWebsiteUrl (from verified places_cache) is valid -> return it.
 * 2) If groundingSources is non-empty -> permit candidateWebsiteUrl only if its URL/hostname
 *    matches a groundingSource; otherwise pick the best keyword-matched groundingSource URI.
 * 3) If groundingSources is empty (not grounded) -> never trust candidateWebsiteUrl; return null.
 */
export function matchVerifiedWebsiteUrl(input: {
  title: string;
  candidateWebsiteUrl?: string | null;
  knownPlaceWebsiteUrl?: string | null;
  groundingSources: GroundingSource[];
}): string | null {
  const safeKnown = sanitizeExternalUrl(input.knownPlaceWebsiteUrl);
  if (safeKnown) {
    return safeKnown;
  }

  const validSources = input.groundingSources
    .map((s) => ({
      title: s.title.trim(),
      uri: sanitizeExternalUrl(s.uri) ?? "",
    }))
    .filter((s) => Boolean(s.uri));

  if (validSources.length === 0) {
    return null;
  }

  const safeCandidate = sanitizeExternalUrl(input.candidateWebsiteUrl);
  if (safeCandidate) {
    const candidateHost = normalizeHostname(safeCandidate);
    const matchesSource = validSources.some((source) => {
      if (source.uri === safeCandidate) return true;
      const sourceHost = normalizeHostname(source.uri);
      if (candidateHost && sourceHost && candidateHost === sourceHost) {
        return true;
      }
      if (
        candidateHost &&
        candidateHost.includes(".") &&
        source.title.toLowerCase().includes(candidateHost)
      ) {
        return true;
      }
      return false;
    });

    if (matchesSource) {
      return safeCandidate;
    }
  }

  const titleKeywords = extractMeaningfulKeywords(input.title);
  if (titleKeywords.length === 0) {
    return null;
  }

  let bestUri: string | null = null;
  let bestScore = 0;

  for (const source of validSources) {
    const haystack = `${source.title} ${source.uri}`.toLowerCase();
    let score = 0;
    for (const kw of titleKeywords) {
      if (haystack.includes(kw)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestUri = source.uri;
    }
  }

  return bestScore > 0 ? bestUri : null;
}

export function sanitizeExternalUrl(
  url: string | null | undefined
): string | null {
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

/**
 * Builds clickable Website-first (or Events & Hours fallback) and Directions links for a place/outing.
 */
export function buildPlaceLinks(input: {
  name: string;
  address?: string | null;
  mapsUrl?: string | null;
  mapsQuery?: string | null;
  websiteUrl?: string | null;
  locationLabel?: string;
  locale: Locale;
}): RecommendationLink[] {
  const isKo = input.locale === "ko";
  const cleanName = input.name.trim();
  const cleanLocation = input.locationLabel?.trim() || "";
  const cleanAddress = input.address?.trim() || "";
  const cleanMapsQuery = input.mapsQuery?.trim() || "";

  const links: RecommendationLink[] = [];

  const safeWebsiteUrl = sanitizeExternalUrl(input.websiteUrl);
  if (safeWebsiteUrl) {
    links.push({
      kind: "website",
      label: isKo ? "웹사이트 보기" : "Visit Website",
      url: safeWebsiteUrl,
    });
  } else {
    const searchQuery = [cleanName, cleanLocation, "hours events"]
      .filter(Boolean)
      .join(" ");
    links.push({
      kind: "search",
      label: isKo ? "일정·운영시간" : "Events & Hours",
      url: `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`,
    });
  }

  let safeMapsUrl = sanitizeExternalUrl(input.mapsUrl);
  if (!safeMapsUrl) {
    if (cleanAddress) {
      safeMapsUrl = `https://www.google.com/maps/place/${encodeURIComponent(`${cleanName}, ${cleanAddress}`)}`;
    } else {
      const fallbackPlace =
        cleanMapsQuery ||
        (cleanLocation ? `${cleanName}, ${cleanLocation}` : cleanName);
      safeMapsUrl = `https://www.google.com/maps/place/${encodeURIComponent(fallbackPlace)}`;
    }
  }

  links.push({
    kind: "maps",
    label: isKo ? "길찾기" : "Directions",
    url: safeMapsUrl,
  });

  return links;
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
  childAgeMonths: number,
  locale: Locale,
  locationLabel?: string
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

  const openSuffix =
    place.isOpenNow === true
      ? " (open now)"
      : place.isOpenNow === false
        ? " (currently closed)"
        : "";

  const whyItFits = `${place.distanceLabel}${openSuffix} — ${meta.whyPhrase} for a ${childAgeMonths}-month-old.`;
  const links = buildPlaceLinks({
    name: place.name,
    address: place.address,
    mapsUrl: place.mapsUrl,
    websiteUrl: place.websiteUrl,
    locationLabel,
    locale,
  });

  const item: RecommendationItem = {
    id: `place:${place.googlePlaceId}`,
    sourceType: "place",
    activityId: null,
    placeCacheId: place.id,
    title: place.name,
    description: meta.descriptionPrefix,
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
    links,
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
  excludeIdSet: Set<string>,
  excludeTitleSet: Set<string>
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
  if (
    excludeIdSet.has(item.id) ||
    excludeTitleSet.has(item.title.trim().toLowerCase())
  ) {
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

function isOutingsImpractical(
  constraints: RefinementConstraints
): boolean {
  return constraints.indoorOnly;
}

function getItemPriorityTier(
  item: RecommendationItem,
  weather: WeatherSnapshot
): number {
  const isOutdoorUnfriendly =
    !weather.outdoorFriendly || weather.condition === "rainy";
  if (item.sourceType === "place") {
    if (isOutdoorUnfriendly && item.setting === "outdoor") {
      return 1.5;
    }
    const hasWebsite = item.links?.some((l) => l.kind === "website") ?? false;
    return hasWebsite ? 0 : 1;
  }
  return 2;
}

function prioritizeBucketItems(
  items: RecommendationItem[],
  constraints: RefinementConstraints,
  weather: WeatherSnapshot
): RecommendationItem[] {
  if (isOutingsImpractical(constraints)) {
    return items;
  }
  return items
    .map((item, idx) => ({ item, idx, tier: getItemPriorityTier(item, weather) }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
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
    return prioritizeBucketItems(
      sorted.map((c) => c.item),
      constraints,
      weather
    );
  }

  const outingsImpractical = isOutingsImpractical(constraints);
  const isRainyOrUnfriendly =
    !weather.outdoorFriendly || weather.condition === "rainy";

  const chosen: CandidateMeta[] = [];
  const chosenIds = new Set<string>();

  // When outings are practical, include up to 3 viable real places (preferring indoor POIs in cold/rainy weather and places with websites)
  if (!outingsImpractical) {
    const viablePlaces = sorted
      .filter(
        (c) =>
          c.item.sourceType === "place" &&
          c.item.isOpenNow !== false &&
          c.item.score >= 45 &&
          (!isRainyOrUnfriendly || c.item.setting !== "outdoor") &&
          (!constraints.noCar ||
            (c.distanceMeters != null &&
              c.distanceMeters <= WALKING_MAX_METERS))
      )
      .sort((a, b) => {
        const tierDiff =
          getItemPriorityTier(a.item, weather) -
          getItemPriorityTier(b.item, weather);
        if (tierDiff !== 0) return tierDiff;
        if (b.item.score !== a.item.score) return b.item.score - a.item.score;
        return a.item.title.localeCompare(b.item.title);
      });

    for (const place of viablePlaces.slice(0, 3)) {
      chosen.push(place);
      chosenIds.add(place.item.id);
    }
  }

  for (const candidate of sorted) {
    if (chosen.length >= MAX_ITEMS_PER_BUCKET) break;
    if (chosenIds.has(candidate.item.id)) continue;
    chosen.push(candidate);
    chosenIds.add(candidate.item.id);
  }

  // Keep 1 at-home / generic fallback when fewer than 4 POIs fill the bucket
  const placeCount = chosen.filter((c) => c.item.sourceType === "place").length;
  const hasGeneric = chosen.some((c) => c.item.sourceType === "generic");
  if (!hasGeneric && placeCount < MAX_ITEMS_PER_BUCKET) {
    const bestGeneric = sorted.find((c) => c.item.sourceType === "generic");
    if (bestGeneric) {
      if (chosen.length < MAX_ITEMS_PER_BUCKET) {
        chosen.push(bestGeneric);
      } else {
        chosen[chosen.length - 1] = bestGeneric;
      }
    }
  }

  const scoreOrdered = chosen
    .sort((a, b) => b.item.score - a.item.score)
    .map((c) => c.item);

  return prioritizeBucketItems(scoreOrdered, constraints, weather);
}

const llmBucketEntrySchema = z.object({
  id: z.string().trim().min(1).max(200).optional(),
  sourceType: z.enum(["generic", "place", "custom"]).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().min(1).max(600).optional(),
  whyItFits: z.string().trim().min(1).max(360).optional(),
  setting: z.enum(["indoor", "outdoor", "either"]).optional(),
  energyLevel: z.enum(["calm", "moderate", "active"]).optional(),
  prepMinutes: z.coerce.number().min(0).max(120).optional(),
  materials: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  address: z.string().trim().max(240).optional().nullable(),
  mapsQuery: z.string().trim().max(240).optional().nullable(),
  websiteUrl: z.string().trim().max(500).optional().nullable(),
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
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

/**
 * Parses LLM JSON output (even if wrapped in prose or markdown fences),
 * recovering complete bucket item objects if the response was truncated
 * mid-string near the end of the output token budget.
 */
export function parseLlmBucketsJson(rawText: string): unknown {
  const cleaned = stripJsonCodeFences(rawText);
  let jsonCandidate = cleaned;
  if (!jsonCandidate.startsWith("{")) {
    const firstBrace = jsonCandidate.indexOf("{");
    const lastBrace = jsonCandidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      jsonCandidate = jsonCandidate.slice(firstBrace, lastBrace + 1);
    }
  }
  try {
    return JSON.parse(jsonCandidate);
  } catch (originalError) {
    const recovered: Record<TimeBucket, unknown[]> = {
      quick: [],
      one_hour: [],
      two_hours: [],
      half_full_day: [],
    };
    let totalRecovered = 0;

    for (const bucket of TIME_BUCKETS) {
      const keyMatch = new RegExp(`"${bucket}"\\s*:\\s*\\[`).exec(cleaned);
      if (!keyMatch) continue;
      let i = keyMatch.index + keyMatch[0].length;
      while (i < cleaned.length) {
        // Skip whitespace and commas
        while (
          i < cleaned.length &&
          (cleaned[i] === " " ||
            cleaned[i] === "\n" ||
            cleaned[i] === "\r" ||
            cleaned[i] === "\t" ||
            cleaned[i] === ",")
        ) {
          i += 1;
        }
        if (i >= cleaned.length || cleaned[i] === "]") break;
        if (cleaned[i] !== "{") break;

        // Scan balanced object literal respecting JSON strings & escapes
        const start = i;
        let depth = 0;
        let inString = false;
        let escaped = false;
        let closed = false;

        for (; i < cleaned.length; i += 1) {
          const ch = cleaned[i];
          if (inString) {
            if (escaped) {
              escaped = false;
            } else if (ch === "\\") {
              escaped = true;
            } else if (ch === '"') {
              inString = false;
            }
            continue;
          }
          if (ch === '"') {
            inString = true;
          } else if (ch === "{") {
            depth += 1;
          } else if (ch === "}") {
            depth -= 1;
            if (depth === 0) {
              closed = true;
              i += 1;
              break;
            }
          }
        }

        if (!closed) break;
        const slice = cleaned.slice(start, i);
        try {
          const obj: unknown = JSON.parse(slice);
          recovered[bucket].push(obj);
          totalRecovered += 1;
        } catch {
          break;
        }
      }
    }

    if (totalRecovered > 0) {
      console.warn(
        `[LittleHours LLM] Recovered ${totalRecovered} complete items from truncated JSON response`
      );
      return { buckets: recovered };
    }

    throw originalError;
  }
}

function buildLlmPrompt(
  input: RankRecommendationsInput,
  candidatePoolByBucket: Record<TimeBucket, RecommendationItem[]>,
  constraints: RefinementConstraints,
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
      }));
  }

  const nearbyPlacesSummary = input.places.slice(0, 12).map((p) => ({
    id: `place:${p.googlePlaceId}`,
    name: p.name,
    category: p.category,
    distanceLabel: p.distanceLabel,
    address: p.address,
    openStatus: p.openStatusLabel,
    isOutdoor: p.isOutdoor,
    websiteUrl: p.websiteUrl ?? null,
    suggestedBucket: p.suggestedBucket,
  }));

  const locationLabel = input.locationLabel?.trim() || "Nearby";
  const isKorean = locale === "ko";
  const isRainyOrUnfriendly =
    !input.weather.outdoorFriendly || input.weather.condition === "rainy";
  const outingsImpractical = constraints.indoorOnly;

  const cleanExcludeTitles = (input.excludeTitles ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 40);

  const weatherPoiDirective =
    isRainyOrUnfriendly && !outingsImpractical
      ? `Weather is chilly/wet — prioritize REAL INDOOR POIs (public libraries, children's museums, aquariums, indoor play spaces, science centers) FIRST in every bucket, NOT just at-home activities!`
      : ``;

  const mixInstruction = outingsImpractical
    ? `Mix requirement: Because the parent explicitly requested indoor/at-home only, prioritize 3 creative, concrete at-home ideas ("sourceType":"custom") per bucket and only include an indoor local outing if genuinely practical.`
    : `Mix requirement — Prioritize real POIs: return 2–3 real grounded POIs ("sourceType":"place") with official websites FIRST + at most 1 at-home idea ("sourceType":"custom") per bucket! Keep each description concise (1–2 short sentences, under 180 chars) and each whyItFits under 120 chars.`;

  const languageInstructions = isKorean
    ? [
        `Language (locale=ko): Write ALL "title", "description", "whyItFits", and "materials" in warm, natural, parent-friendly Korean. Keep real proper place names recognizable (you may add natural Korean context around them).`,
      ]
    : [
        `Language (locale=en): Write ALL "title", "description", "whyItFits", and "materials" in warm, crisp, parent-friendly English.`,
      ];

  return [
    `You are LittleHours, a creative, practical toddler activity planner and local outing guide.`,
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
    cleanExcludeTitles.length > 0
      ? `Avoid repeating these recently shown ideas: ${cleanExcludeTitles.join(" | ")}`
      : ``,
    input.refreshNonce && input.refreshNonce > 0
      ? `Refresh requested (nonce=${input.refreshNonce}): invent genuinely fresh, unexpected ideas different from previous lists.`
      : ``,
    `Creative quality & grounding rules:`,
    `- Use Google Search to find REAL, currently operating toddler-friendly POIs & local events in ${locationLabel} (parks, playgrounds, public library storytimes, children's museums, zoos, farms, splash pads, indoor play spaces) with their real official websites.`,
    `- NEVER invent or guess a venue name, address, or website URL. Every "place" must be a real place found via Google Search or listed in "Real nearby places grounding" below.`,
    `- Be specific, vivid, and non-generic. Never suggest vague clichés like "play with toys" or "go to a park".`,
    `- Each "description" must be a concrete, actionable 2-sentence parent guide: exact setup steps, playful twist, what to bring, or what to do there.`,
    `- Do NOT repeat the street address inside 'description' (put the full street address in the 'address' field only).`,
    `- Each "whyItFits" must be a tailored 1-sentence reason referencing ${input.childName}'s age (${input.childAgeMonths} months), today's weather, mood, or ${locationLabel}.`,
    `- You may EITHER suggest real grounded local outings ("sourceType":"place") found via Google Search and brand-new at-home ideas ("sourceType":"custom"), OR adapt/reference a strong candidate from the grounding list below by keeping its "id".`,
    mixInstruction,
    weatherPoiDirective,
    `- For EVERY local outing/event/park/library/museum ("sourceType":"place"):`,
    `  1) ALWAYS provide the exact official venue name + full street address in "address" and "mapsQuery" (e.g. "Cozby Library and Community Commons, 177 N Heartz Rd, Coppell, TX 75019") so Google Maps opens the exact POI page.`,
    `  2) Provide the real official "websiteUrl" (city parks & rec, public library events/storytime page, museum/zoo official website) whenever found via Google Search or listed in Real nearby places (use null if unsure — never guess a URL).`,
    ...languageInstructions,
    `Return STRICT JSON only (no markdown) with shape:`,
    `{"buckets":{"quick":[...],"one_hour":[...],"two_hours":[...],"half_full_day":[...]}}`,
    `Each item shape:`,
    `{"id":"optional-candidate-id","sourceType":"custom"|"place"|"generic","title":"...","description":"2 concrete sentences","whyItFits":"1 tailored sentence","setting":"indoor"|"outdoor"|"either","energyLevel":"calm"|"moderate"|"active","prepMinutes":5,"materials":["item1","item2"],"tags":["tag1","tag2"],"address":"Exact street address, City, State ZIP (required for outings when known)","mapsQuery":"Official Venue Name, Full Street Address, City, State ZIP (required for outings)","websiteUrl":"Official https:// venue/event URL or null"}`,
    `Real nearby places grounding:`,
    JSON.stringify(nearbyPlacesSummary),
    `Candidate activity inspiration:`,
    JSON.stringify(compactCandidates),
  ]
    .filter(Boolean)
    .join("\n");
}

const GEMINI_MODEL_CACHE_TTL_MS = 60 * 60 * 1000;
let cachedGeminiModel: { model: string; expiresAt: number } | null = null;

function getCachedGeminiModel(): string | null {
  if (!cachedGeminiModel) return null;
  if (Date.now() > cachedGeminiModel.expiresAt) {
    cachedGeminiModel = null;
    return null;
  }
  return cachedGeminiModel.model;
}

function setCachedGeminiModel(model: string): void {
  cachedGeminiModel = {
    model,
    expiresAt: Date.now() + GEMINI_MODEL_CACHE_TTL_MS,
  };
}

export function clearGeminiModelCache(): void {
  cachedGeminiModel = null;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const PREFERRED_GEMINI_FLASH_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];

async function discoverGeminiFlashModel(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal
): Promise<string | null> {
  try {
    const res = await fetchImpl(
      `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`,
      {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
        signal,
      }
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const usable = (payload.models ?? [])
      .filter(
        (m) =>
          typeof m.name === "string" &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent")
      )
      .map((m) => m.name!.replace(/^models\//, ""));

    for (const preferred of PREFERRED_GEMINI_FLASH_MODELS) {
      if (usable.includes(preferred)) return preferred;
    }

    const flashCandidate = usable.find(
      (name) =>
        name.includes("flash") &&
        !name.includes("audio") &&
        !name.includes("image") &&
        !name.includes("tts") &&
        !name.includes("embedding")
    );
    if (flashCandidate) return flashCandidate;

    const anyGemini = usable.find(
      (name) =>
        name.startsWith("gemini-") &&
        !name.includes("embedding") &&
        !name.includes("aqa")
    );
    return anyGemini ?? null;
  } catch {
    return null;
  }
}

async function callLlmProvider(
  provider: "openai" | "anthropic" | "gemini",
  config: LlmConfig,
  prompt: string,
  fetchImpl: typeof fetch
): Promise<{
  text: string;
  actualModel: string;
  groundingSources: GroundingSource[];
  isGrounded: boolean;
}> {
  const apiKey = config.apiKey?.trim().replace(/^["']|["']$/g, "");
  if (!apiKey) {
    throw new Error("Missing LLM API key");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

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
          temperature: 0.7,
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
        const errText = await response.text().catch(() => "");
        throw new Error(
          `OpenAI API returned ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("Empty OpenAI response");
      return {
        text: content,
        actualModel: model,
        groundingSources: [],
        isGrounded: false,
      };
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
          max_tokens: 3200,
          temperature: 0.7,
          system:
            "You return strict JSON matching the requested schema. No markdown or commentary.",
          messages: [{ role: "user", content: prompt }],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(
          `Anthropic API returned ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`
        );
      }

      const data = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const textBlock = data.content?.find((c) => c.type === "text")?.text;
      if (!textBlock) throw new Error("Empty Anthropic response");
      return {
        text: textBlock,
        actualModel: model,
        groundingSources: [],
        isGrounded: false,
      };
    }

    // gemini (with live Google Search Grounding + automatic fallback if 400/404)
    const baseUrl = (
      config.baseUrl?.trim() || "https://generativelanguage.googleapis.com/v1beta"
    ).replace(/\/$/, "");
    const requestedModel =
      config.model?.trim() || getCachedGeminiModel() || DEFAULT_GEMINI_MODEL;

    type GeminiAttemptResult =
      | {
          ok: true;
          text: string;
          groundingSources: GroundingSource[];
          isGrounded: boolean;
        }
      | { ok: false; status: number; detail: string };

    const invokeGemini = async (
      candidateModel: string,
      useGrounding: boolean
    ): Promise<GeminiAttemptResult> => {
      const requestBody = useGrounding
        ? {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 1.0,
              maxOutputTokens: 8192,
            },
          }
        : {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 8192,
              responseMimeType: "application/json",
            },
          };

      const response = await fetchImpl(
        `${baseUrl}/models/${encodeURIComponent(candidateModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const rawErr = await response.text().catch(() => "");
        const detail = rawErr.replace(/\s+/g, " ").slice(0, 240);
        return { ok: false, status: response.status, detail };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          groundingMetadata?: {
            groundingChunks?: Array<{
              web?: { title?: string; uri?: string };
            }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim();
      if (!text) {
        return { ok: false, status: 502, detail: "Empty Gemini response" };
      }

      const rawChunks =
        data.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundingSources: GroundingSource[] = useGrounding
        ? rawChunks
            .map((c) => ({
              title: typeof c.web?.title === "string" ? c.web.title.trim() : "",
              uri: sanitizeExternalUrl(c.web?.uri) ?? "",
            }))
            .filter((s) => Boolean(s.uri))
        : [];
      const isGrounded = useGrounding && groundingSources.length > 0;

      if (useGrounding) {
        console.info(
          `[LittleHours LLM] Search grounding returned ${groundingSources.length} chunks`
        );
      }

      return { ok: true, text, groundingSources, isGrounded };
    };

    const tryGeminiModel = async (
      candidateModel: string
    ): Promise<GeminiAttemptResult> => {
      const groundedAttempt = await invokeGemini(candidateModel, true);
      if (groundedAttempt.ok) {
        return groundedAttempt;
      }
      if (groundedAttempt.status === 400) {
        console.warn(
          `[LittleHours LLM] Gemini model "${candidateModel}" returned 400 with Google Search grounding; retrying without tools`
        );
        return invokeGemini(candidateModel, false);
      }
      return groundedAttempt;
    };

    const firstAttempt = await tryGeminiModel(requestedModel);
    if (firstAttempt.ok) {
      setCachedGeminiModel(requestedModel);
      return {
        text: firstAttempt.text,
        actualModel: requestedModel,
        groundingSources: firstAttempt.groundingSources,
        isGrounded: firstAttempt.isGrounded,
      };
    }

    if (firstAttempt.status === 404) {
      console.warn(
        `[LittleHours LLM] Gemini model "${requestedModel}" returned 404 (${firstAttempt.detail || "not found"}); discovering available Gemini Flash model...`
      );
      const discovered = await discoverGeminiFlashModel(
        baseUrl,
        apiKey,
        fetchImpl,
        controller.signal
      );
      const fallbackModels = Array.from(
        new Set(
          [
            discovered,
            "gemini-3.5-flash-lite",
            "gemini-3.5-flash",
            "gemini-flash-latest",
            "gemini-2.5-flash-lite",
          ].filter(
            (m): m is string => Boolean(m) && m !== requestedModel
          )
        )
      );

      for (const fallbackModel of fallbackModels) {
        const retry = await tryGeminiModel(fallbackModel);
        if (retry.ok) {
          console.info(
            `[LittleHours LLM] Auto-discovered working Gemini model: ${fallbackModel}`
          );
          setCachedGeminiModel(fallbackModel);
          return {
            text: retry.text,
            actualModel: fallbackModel,
            groundingSources: retry.groundingSources,
            isGrounded: retry.isGrounded,
          };
        }
        if (retry.status !== 404) {
          throw new Error(
            `Gemini API (${fallbackModel}) returned ${retry.status}${retry.detail ? `: ${retry.detail}` : ""}`
          );
        }
      }
    }

    throw new Error(
      `Gemini API (${requestedModel}) returned ${firstAttempt.status}${firstAttempt.detail ? `: ${firstAttempt.detail}` : ""}`
    );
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
        model: modelOverride || DEFAULT_GEMINI_MODEL,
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
      model: modelOverride || DEFAULT_GEMINI_MODEL,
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
  const excludeTitleSet = new Set(
    (input.excludeTitles ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );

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
      excludeIdSet,
      excludeTitleSet
    );
    candidate.item = tailorWhyItFitsForRefinement(
      candidate.item,
      constraints,
      input.refinementPrompt
    );
    candidatesByBucket[activity.timeBucket].push(candidate);
  }

  for (const place of input.places) {
    const candidate = placeToCandidate(
      place,
      input.childAgeMonths,
      locale,
      input.locationLabel
    );
    candidate.item.score = scoreCandidate(
      candidate,
      input,
      constraints,
      excludeIdSet,
      excludeTitleSet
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
    const prompt = buildLlmPrompt(input, poolByBucket, constraints, locale);
    const {
      text: rawText,
      actualModel,
      groundingSources,
      isGrounded,
    } = await callLlmProvider(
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
    const finalProviderLabel =
      resolvedLlm.provider === "gemini"
        ? `gemini:${actualModel}`
        : resolvedLlm.provider;
    const parsedJson: unknown = parseLlmBucketsJson(rawText);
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
      const seenIds = new Set<string>();
      const seenTitles = new Set<string>();
      const selected: RecommendationItem[] = [];

      for (let idx = 0; idx < llmEntries.length; idx += 1) {
        if (selected.length >= MAX_ITEMS_PER_BUCKET) break;
        const entry = llmEntries[idx]!;
        const matchedCandidate = entry.id ? poolMap.get(entry.id) : undefined;

        if (matchedCandidate) {
          if (seenIds.has(matchedCandidate.id)) continue;

          const mergedTitle = entry.title?.trim() || matchedCandidate.title;
          const mergedAddress =
            entry.address !== undefined
              ? entry.address
              : matchedCandidate.address;

          let mergedLinks = matchedCandidate.links;
          const existingMapsUrl = matchedCandidate.links?.find(
            (l) => l.kind === "maps"
          )?.url;
          const existingWebsiteUrl = matchedCandidate.links?.find(
            (l) => l.kind === "website"
          )?.url;
          const verifiedWebsiteUrl = matchVerifiedWebsiteUrl({
            title: mergedTitle,
            candidateWebsiteUrl: entry.websiteUrl,
            knownPlaceWebsiteUrl: existingWebsiteUrl ?? null,
            groundingSources,
          });

          if (
            matchedCandidate.sourceType === "place" ||
            entry.sourceType === "place" ||
            Boolean(entry.mapsQuery)
          ) {
            mergedLinks = buildPlaceLinks({
              name: mergedTitle,
              address: mergedAddress,
              mapsUrl: existingMapsUrl ?? null,
              mapsQuery: entry.mapsQuery ?? null,
              websiteUrl: verifiedWebsiteUrl,
              locationLabel: input.locationLabel,
              locale,
            });
          } else if (verifiedWebsiteUrl) {
            mergedLinks = [
              {
                kind: "website",
                label: locale === "ko" ? "웹사이트 보기" : "Visit Website",
                url: verifiedWebsiteUrl,
              },
              ...(matchedCandidate.links ?? []).filter(
                (l) => l.kind !== "website"
              ),
            ];
          }

          seenIds.add(matchedCandidate.id);
          seenTitles.add(mergedTitle.toLowerCase());
          selected.push({
            ...matchedCandidate,
            title: mergedTitle,
            description:
              entry.description?.trim() || matchedCandidate.description,
            whyItFits: entry.whyItFits?.trim() || matchedCandidate.whyItFits,
            setting: entry.setting ?? matchedCandidate.setting,
            energyLevel: entry.energyLevel ?? matchedCandidate.energyLevel,
            prepMinutes:
              entry.prepMinutes !== undefined
                ? Math.round(entry.prepMinutes)
                : matchedCandidate.prepMinutes,
            materials:
              entry.materials && entry.materials.length > 0
                ? entry.materials
                : matchedCandidate.materials,
            tags:
              entry.tags && entry.tags.length > 0
                ? entry.tags.map((t) => t.toLowerCase())
                : matchedCandidate.tags,
            address: mergedAddress,
            links: mergedLinks,
          });
          continue;
        }

        // Freshly generated recommendation (not in candidate pool)
        const genTitle = entry.title?.trim();
        const genDescription = entry.description?.trim();
        if (!genTitle || !genDescription) {
          continue;
        }

        const isInventedPlace =
          entry.sourceType === "place" ||
          Boolean(entry.mapsQuery?.trim()) ||
          Boolean(entry.address?.trim());

        // Strict anti-hallucination guardrail: never allow invented places unless grounded via Google Search
        if (isInventedPlace && !isGrounded) {
          continue;
        }

        const titleKey = genTitle.toLowerCase();
        if (seenTitles.has(titleKey)) {
          continue;
        }

        let genId = `gen:${bucket}:${idx}`;
        let suffix = 1;
        while (seenIds.has(genId)) {
          genId = `gen:${bucket}:${idx}_${suffix}`;
          suffix += 1;
        }

        const resolvedSourceType =
          entry.sourceType ??
          (entry.mapsQuery?.trim() || entry.address?.trim() ? "place" : "custom");

        const verifiedWebsiteUrl = matchVerifiedWebsiteUrl({
          title: genTitle,
          candidateWebsiteUrl: entry.websiteUrl,
          knownPlaceWebsiteUrl: null,
          groundingSources,
        });
        let genLinks: RecommendationLink[] | undefined;
        if (resolvedSourceType === "place" || Boolean(entry.mapsQuery?.trim())) {
          genLinks = buildPlaceLinks({
            name: genTitle,
            address: entry.address ?? null,
            mapsQuery: entry.mapsQuery ?? null,
            websiteUrl: verifiedWebsiteUrl,
            locationLabel: input.locationLabel,
            locale,
          });
        } else if (verifiedWebsiteUrl) {
          genLinks = [
            {
              kind: "website",
              label: locale === "ko" ? "웹사이트 보기" : "Visit Website",
              url: verifiedWebsiteUrl,
            },
          ];
        }

        const defaultWhy =
          locale === "ko"
            ? `${input.childAgeMonths}개월 ${input.childName}에게 지금 날씨와 시간에 잘 어울리는 활동이에요.`
            : `Tailored for ${input.childName} (${input.childAgeMonths} months) right now.`;

        seenIds.add(genId);
        seenTitles.add(titleKey);
        selected.push({
          id: genId,
          sourceType: resolvedSourceType,
          activityId: null,
          placeCacheId: null,
          title: genTitle,
          description: genDescription,
          whyItFits: entry.whyItFits?.trim() || defaultWhy,
          timeBucket: bucket,
          setting:
            entry.setting ??
            (resolvedSourceType === "place" ? "either" : "indoor"),
          energyLevel: entry.energyLevel ?? "moderate",
          prepMinutes:
            entry.prepMinutes !== undefined
              ? Math.round(entry.prepMinutes)
              : resolvedSourceType === "place"
                ? 10
                : 5,
          materials: entry.materials ?? [],
          tags:
            entry.tags && entry.tags.length > 0
              ? entry.tags.map((t) => t.toLowerCase())
              : [resolvedSourceType === "place" ? "outings" : "creative"],
          address: entry.address ?? null,
          links: genLinks,
          score: 95 - selected.length * 3,
        });
      }

      // Fill any remaining slots with deterministic items
      for (const fallbackItem of deterministicBuckets[bucket]) {
        if (selected.length >= MAX_ITEMS_PER_BUCKET) break;
        if (
          seenIds.has(fallbackItem.id) ||
          seenTitles.has(fallbackItem.title.trim().toLowerCase())
        ) {
          continue;
        }
        seenIds.add(fallbackItem.id);
        seenTitles.add(fallbackItem.title.trim().toLowerCase());
        selected.push(fallbackItem);
      }

      mergedBuckets[bucket] = prioritizeBucketItems(
        selected,
        constraints,
        input.weather
      );
    }

    console.info(
      `[LittleHours LLM] Succeeded via ${finalProviderLabel} (locale=${locale})`
    );

    return {
      buckets: mergedBuckets,
      provider: finalProviderLabel,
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
