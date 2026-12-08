import type { TimeBucket } from "@/db/schema";
import type { Locale, TimeOfDay } from "./types";

export const LOCALE_STORAGE_KEY = "littlehours_locale";
export const LOCATION_STORAGE_KEY = "littlehours_location";
export const BUCKET_STORAGE_KEY = "littlehours_bucket";

export interface SavedLocation {
  lat: number;
  lng: number;
  label: string;
  mode: "gps" | "manual";
}

export interface Dictionary {
  appSubtitle: string;
  navIdeas: string;
  navHistory: string;
  navProfile: string;
  refreshAria: string;
  freshIdeasBtn: string;
  freshIdeasLoading: string;
  providerGemini: string;
  providerLocal: string;
  providerFallbackHint: string;
  timeBuckets: Record<TimeBucket, { label: string; duration: string }>;
  timeOfDay: Record<TimeOfDay, string>;
  context: {
    locating: string;
    setLocation: string;
    changeLocation: string;
    weatherLoading: string;
    usingGps: string;
  };
  refine: {
    placeholder: string;
    submitAria: string;
    clearAria: string;
    activePrefix: string;
    reset: string;
    chips: Array<{ label: string; prompt: string }>;
  };
  card: {
    nearbyOuting: string;
    atHome: string;
    aiIdea: string;
    zeroPrep: string;
    prepMin: (min: number) => string;
    energyCalm: string;
    energyModerate: string;
    energyActive: string;
    openNow: string;
    closed: string;
    hoursUnknown: string;
    whyItFits: (ageMonths: number) => string;
    linkMaps: string;
    linkWebsite: string;
    linkSearch: string;
    detailsToggle: string;
    detailsOutingToggle: string;
    mapPreviewTitle: string;
    materialsLabel: string;
    addressLabel: string;
    rateCta: string;
  };
  feedback: {
    title: string;
    prompt: string;
    noteLabel: string;
    notePlaceholder: string;
    submit: string;
    submitting: string;
    selectRatingError: string;
    scale: Array<{ score: number; label: string }>;
  };
  locationModal: {
    title: string;
    subtitle: string;
    useGps: string;
    locatingGps: string;
    searchPlaceholder: string;
    searchButton: string;
    searching: string;
    noResults: string;
    currentLabel: string;
    close: string;
  };
  history: {
    learnedTitle: string;
    starterSummary: string;
    ratedBadge: (n: number) => string;
    sessionsBadge: (n: number) => string;
    lovedTags: string;
    skipTags: string;
    recentTitle: string;
    emptyTitle: string;
    emptyBody: string;
    justNow: string;
    hoursAgo: (h: number) => string;
    yesterday: string;
    daysAgo: (d: number) => string;
    retry: string;
  };
  profile: {
    title: string;
    subtitle: string;
    nameLabel: string;
    birthdateLabel: string;
    notesLabel: string;
    notesPlaceholder: string;
    save: string;
    saving: string;
    saved: string;
    aiStatusTitle: string;
    aiStatusGemini: string;
    aiStatusLocal: string;
    installTitle: string;
    installIos: string;
    installAndroid: string;
    retry: string;
  };
  emptyBucketTitle: string;
  emptyBucketBody: string;
  errorTitle: string;
  tryAgain: string;
  toastSavedFeedback: (rating: number, title: string) => string;
  toastUpdatedProfile: (name: string, ageLabel: string) => string;
  toastLocationUpdated: (label: string) => string;
  toastGpsUnavailable: string;
  toastRefreshed: string;
}

const EN: Dictionary = {
  appSubtitle: "Zero-screen ideas for right now",
  navIdeas: "Ideas",
  navHistory: "History",
  navProfile: "Profile",
  refreshAria: "Refresh recommendations",
  freshIdeasBtn: "Show fresh ideas",
  freshIdeasLoading: "Finding fresh ideas...",
  providerGemini: "Gemini AI",
  providerLocal: "Local ranker",
  providerFallbackHint: "Add GEMINI_API_KEY in .env to enable Gemini AI",
  timeBuckets: {
    quick: { label: "Quick", duration: "15–30 min" },
    one_hour: { label: "1 Hour", duration: "45–75 min" },
    two_hours: { label: "2 Hours", duration: "1.5–2.5 hrs" },
    half_full_day: { label: "Half / Full Day", duration: "3+ hrs" },
  },
  timeOfDay: {
    early_morning: "Early morning",
    morning: "Morning",
    midday: "Midday",
    afternoon: "Afternoon",
    evening: "Evening",
  },
  context: {
    locating: "Locating...",
    setLocation: "Set location",
    changeLocation: "Change location",
    weatherLoading: "Loading weather...",
    usingGps: "GPS",
  },
  refine: {
    placeholder: "Refine live: e.g. cranky, no car, loves water...",
    submitAria: "Apply refinement",
    clearAria: "Clear refinement",
    activePrefix: "Filtered by",
    reset: "Reset",
    chips: [
      { label: "Cranky", prompt: "cranky, need something gentle" },
      { label: "No car", prompt: "no car, walking distance or at home" },
      { label: "Loves water", prompt: "loves water play" },
      { label: "Quiet pre-nap", prompt: "something quieter before nap" },
      { label: "Indoor only", prompt: "indoor only" },
      { label: "Burn energy", prompt: "active, burn energy" },
    ],
  },
  card: {
    nearbyOuting: "Nearby Outing",
    atHome: "At Home",
    aiIdea: "Fresh Idea",
    zeroPrep: "Zero prep",
    prepMin: (m) => `${m}m prep`,
    energyCalm: "Calm",
    energyModerate: "Moderate",
    energyActive: "Active",
    openNow: "Open now",
    closed: "Closed",
    hoursUnknown: "Check hours",
    whyItFits: (m) => `Why it fits ${m}m`,
    linkMaps: "Directions",
    linkWebsite: "Visit Website",
    linkSearch: "Events & Hours",
    detailsToggle: "What you'll need",
    detailsOutingToggle: "Details & address",
    mapPreviewTitle: "Map",
    materialsLabel: "What you'll need",
    addressLabel: "Address",
    rateCta: "We did this · Rate it",
  },
  feedback: {
    title: "How did it go?",
    prompt: "Your rating helps LittleHours learn what clicks.",
    noteLabel: "Optional note",
    notePlaceholder: "e.g. Loved pouring water for 20 min, got cold fast...",
    submit: "Save Feedback",
    submitting: "Saving...",
    selectRatingError: "Pick a 1–5 rating first.",
    scale: [
      { score: 1, label: "Flop" },
      { score: 2, label: "Meh" },
      { score: 3, label: "Okay" },
      { score: 4, label: "Hit" },
      { score: 5, label: "Loved" },
    ],
  },
  locationModal: {
    title: "Your Location",
    subtitle: "Used for live weather and real nearby playgrounds, parks & libraries.",
    useGps: "Use Current GPS Location",
    locatingGps: "Getting GPS location...",
    searchPlaceholder: "Search city or neighborhood (e.g. Palo Alto, 강남)...",
    searchButton: "Search",
    searching: "Searching...",
    noResults: "No places found. Try a nearby city name.",
    currentLabel: "Current area",
    close: "Close",
  },
  history: {
    learnedTitle: "Learned Preferences",
    starterSummary:
      "Rate a few activities (Red → Green) and LittleHours will learn what works best and avoid recent repeats.",
    ratedBadge: (n) => `${n} rated`,
    sessionsBadge: (n) => `${n} sessions`,
    lovedTags: "Hits",
    skipTags: "Skip / Lower",
    recentTitle: "Recent Activity Log",
    emptyTitle: "No activities logged yet",
    emptyBody: "Tap \"We did this · Rate it\" on any idea to build your family log.",
    justNow: "Just now",
    hoursAgo: (h) => `${h}h ago`,
    yesterday: "Yesterday",
    daysAgo: (d) => `${d}d ago`,
    retry: "Retry",
  },
  profile: {
    title: "Child Profile",
    subtitle: "Age auto-calculates in months from birthdate.",
    nameLabel: "Child's name",
    birthdateLabel: "Birthdate",
    notesLabel: "Interests, routines & notes",
    notesPlaceholder: "e.g. Loves water, trucks, climbing; naps around 12:30pm",
    save: "Save Profile",
    saving: "Saving...",
    saved: "Saved!",
    aiStatusTitle: "AI Ranking Engine",
    aiStatusGemini: "Connected to Gemini AI for location-aware & bilingual recommendations.",
    aiStatusLocal:
      "Using local fallback ranker. Add GEMINI_API_KEY in .env and restart to enable Gemini AI.",
    installTitle: "Install on Home Screen",
    installIos: "iPhone Safari: tap Share → Add to Home Screen.",
    installAndroid: "Android Chrome: tap Menu (⋮) → Install app.",
    retry: "Retry",
  },
  emptyBucketTitle: "No matches in this bucket",
  emptyBucketBody: "Try clearing your refinement filter or tapping Show fresh ideas.",
  errorTitle: "Couldn't refresh ideas",
  tryAgain: "Try again",
  toastSavedFeedback: (rating, title) =>
    `Saved ${rating}/5 for "${title}" — learning updated.`,
  toastUpdatedProfile: (name, ageLabel) =>
    `Updated profile for ${name} (${ageLabel}).`,
  toastLocationUpdated: (label) => `Location set to ${label}.`,
  toastGpsUnavailable: "GPS unavailable — tap the location pill to search your city.",
  toastRefreshed: "Showing fresh ideas!",
};

const KO: Dictionary = {
  appSubtitle: "지금 바로 해보는 노스크린 육아 아이디어",
  navIdeas: "추천",
  navHistory: "기록",
  navProfile: "프로필",
  refreshAria: "추천 새로고침",
  freshIdeasBtn: "다른 추천 보기",
  freshIdeasLoading: "새로운 아이디어 찾는 중...",
  providerGemini: "Gemini AI",
  providerLocal: "로컬 랭커",
  providerFallbackHint: ".env에 GEMINI_API_KEY를 설정하면 Gemini AI가 활성화됩니다",
  timeBuckets: {
    quick: { label: "짧게", duration: "15–30분" },
    one_hour: { label: "1시간", duration: "45–75분" },
    two_hours: { label: "2시간", duration: "1.5–2.5시간" },
    half_full_day: { label: "반나절 / 하루", duration: "3시간+" },
  },
  timeOfDay: {
    early_morning: "이른 아침",
    morning: "오전",
    midday: "점심",
    afternoon: "오후",
    evening: "저녁",
  },
  context: {
    locating: "위치 확인 중...",
    setLocation: "위치 설정",
    changeLocation: "위치 변경",
    weatherLoading: "날씨 불러오는 중...",
    usingGps: "GPS",
  },
  refine: {
    placeholder: "실시간 조건 입력: 예) 보채고 차 없음, 물놀이 좋아함...",
    submitAria: "조건 적용",
    clearAria: "조건 지우기",
    activePrefix: "적용된 조건",
    reset: "초기화",
    chips: [
      { label: "보챔/짜증", prompt: "보채고 짜증나서 차분한 놀이 필요" },
      { label: "차 없음", prompt: "차 없음, 도보 거리나 집안 놀이" },
      { label: "물놀이", prompt: "물놀이 좋아함" },
      { label: "낮잠 전 조용히", prompt: "낮잠 전에 조용한 놀이" },
      { label: "실내만", prompt: "실내에서만 할 수 있는 놀이" },
      { label: "에너지 발산", prompt: "활동적이고 에너지 발산하는 놀이" },
    ],
  },
  card: {
    nearbyOuting: "주변 나들이",
    atHome: "집콕 놀이",
    aiIdea: "AI 맞춤 놀이",
    zeroPrep: "준비 0분",
    prepMin: (m) => `준비 ${m}분`,
    energyCalm: "차분함",
    energyModerate: "보통",
    energyActive: "활동적",
    openNow: "영업 중",
    closed: "영업 종료",
    hoursUnknown: "운영시간 확인",
    whyItFits: (m) => `${m}개월 아이에게 좋은 이유`,
    linkMaps: "길찾기",
    linkWebsite: "웹사이트 보기",
    linkSearch: "일정·운영시간",
    detailsToggle: "준비물 보기",
    detailsOutingToggle: "주소 및 상세",
    mapPreviewTitle: "지도 미리보기",
    materialsLabel: "준비물",
    addressLabel: "주소",
    rateCta: "이거 했어요 · 평가하기",
  },
  feedback: {
    title: "어땠나요?",
    prompt: "평가를 남기면 다음 추천이 점점 더 똑똑해집니다.",
    noteLabel: "짧은 메모 (선택)",
    notePlaceholder: "예) 물 따르기 20분 동안 집중함, 금방 추워함...",
    submit: "평가 저장",
    submitting: "저장 중...",
    selectRatingError: "먼저 1~5점을 선택해주세요.",
    scale: [
      { score: 1, label: "별로" },
      { score: 2, label: "아쉬움" },
      { score: 3, label: "보통" },
      { score: 4, label: "좋았음" },
      { score: 5, label: "최고!" },
    ],
  },
  locationModal: {
    title: "현재 위치 설정",
    subtitle: "실시간 날씨와 가까운 놀이터·공원·도서관 추천에 사용됩니다.",
    useGps: "현재 GPS 위치 사용하기",
    locatingGps: "GPS 위치 확인 중...",
    searchPlaceholder: "도시나 동네 검색 (예: 강남, 판교, Palo Alto)...",
    searchButton: "검색",
    searching: "검색 중...",
    noResults: "검색 결과가 없습니다. 가까운 도시 이름으로 검색해보세요.",
    currentLabel: "현재 설정된 지역",
    close: "닫기",
  },
  history: {
    learnedTitle: "학습된 취향 요약",
    starterSummary:
      "몇 가지 활동을 평가(빨강 → 초록)하면 아이가 좋아하는 패턴을 학습하고 최근 중복을 피해 추천합니다.",
    ratedBadge: (n) => `평가 ${n}건`,
    sessionsBadge: (n) => `추천 ${n}회`,
    lovedTags: "좋아한 요소",
    skipTags: "피할 요소",
    recentTitle: "최근 활동 기록",
    emptyTitle: "아직 기록된 활동이 없어요",
    emptyBody: "추천 카드에서 \"이거 했어요 · 평가하기\"를 눌러 첫 기록을 남겨보세요.",
    justNow: "방금 전",
    hoursAgo: (h) => `${h}시간 전`,
    yesterday: "어제",
    daysAgo: (d) => `${d}일 전`,
    retry: "다시 시도",
  },
  profile: {
    title: "아이 프로필",
    subtitle: "생년월일을 기준으로 개월 수가 자동 계산됩니다.",
    nameLabel: "아이 이름",
    birthdateLabel: "생년월일",
    notesLabel: "관심사, 낮잠 시간 및 메모",
    notesPlaceholder: "예) 물놀이, 트럭, 기어오르기 좋아함; 12시 30분쯤 낮잠",
    save: "프로필 저장",
    saving: "저장 중...",
    saved: "저장됨!",
    aiStatusTitle: "AI 추천 엔진 상태",
    aiStatusGemini: "Gemini AI에 연결되어 위치·언어 맞춤형 추천을 제공합니다.",
    aiStatusLocal:
      "로컬 랭커 사용 중입니다. .env에 GEMINI_API_KEY를 추가하고 재시작하면 Gemini AI가 활성화됩니다.",
    installTitle: "홈 화면에 앱으로 설치",
    installIos: "아이폰 Safari: 공유 버튼 → 홈 화면에 추가",
    installAndroid: "안드로이드 Chrome: 메뉴(⋮) → 앱 설치",
    retry: "다시 시도",
  },
  emptyBucketTitle: "이 시간대에 맞는 추천이 없어요",
  emptyBucketBody: "조건을 초기화하거나 '다른 추천 보기'를 눌러보세요.",
  errorTitle: "추천을 불러오지 못했어요",
  tryAgain: "다시 시도",
  toastSavedFeedback: (rating, title) =>
    `"${title}" ${rating}/5점 저장 완료 — 추천에 반영됩니다.`,
  toastUpdatedProfile: (name, ageLabel) =>
    `${name} (${ageLabel}) 프로필이 업데이트되었습니다.`,
  toastLocationUpdated: (label) => `위치가 ${label}(으)로 설정되었습니다.`,
  toastGpsUnavailable: "GPS를 사용할 수 없어요 — 위치 버튼을 눌러 동네를 검색해보세요.",
  toastRefreshed: "새로운 아이디어를 불러왔어요!",
};

export function getDictionary(locale: Locale): Dictionary {
  return locale === "ko" ? KO : EN;
}

export function formatLocalizedAge(months: number, locale: Locale): string {
  if (locale === "ko") {
    if (months < 24) return `${months}개월`;
    const years = Math.floor(months / 12);
    const rem = months % 12;
    return rem === 0 ? `만 ${years}세` : `만 ${years}세 ${rem}개월`;
  }
  if (months === 1) return "1 month";
  if (months < 24) return `${months} months`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (rem === 0) return `${years} yrs`;
  return `${years} yrs ${rem} mo`;
}
