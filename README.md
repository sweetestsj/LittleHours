# LittleHours

A zero-screen-time, mobile-first PWA helper for parents to discover age-appropriate, weather-aware, and location-tailored activities for toddlers.

Designed to be self-hosted privately on a home Mac mini and installed directly onto your phone's home screen.

---

## Key Features

- **Instant Context-Aware Recommendations:** Automatically factors in your child's exact age in months, time of day, live local weather (via Open-Meteo), and nearby outings.
- **4 Time Buckets:** Browse ideas organized by how much time you actually have — **Quick (< 30 min)**, **1 Hour**, **2 Hours**, and **Half / Full Day**.
- **Real-Time Free-Text Polish:** Type a quick constraint (e.g., *"toddler is cranky, indoor only, no mess"*) to re-rank and tailor ideas on the spot.
- **5-Point Red → Green Feedback & Learning Loop:** Log activities you tried, rate how they went (1–5), and let LittleHours learn what your toddler loves and what to avoid next time.
- **Installable Zero-Screen-Time PWA:** Warm, distraction-free mobile UI with Service Worker support, home-screen installation, and zero ads or cloud lock-in.
- **Works Out of the Box with Zero API Keys:** Uses free Open-Meteo weather, curated mock outings, and a deterministic local fallback ranker by default — with optional Google Places and LLM provider upgrades.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Lucide Icons
- **Database:** SQLite (`better-sqlite3` in WAL mode) + Drizzle ORM
- **Weather:** Open-Meteo API (no API key required)
- **Optional Integrations:** Google Places API (New), Gemini / Anthropic / OpenAI for LLM ranking & refinement
- **Testing & Quality:** Vitest, ESLint, TypeScript strict typecheck

---

## Local Quickstart

### Prerequisites
- Node.js 22+
- npm

### Run Locally

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Copy environment template
cp .env.example .env

# 3. Start the development server
npm run dev
```

Open [http://localhost:4370/littlehours](http://localhost:4370/littlehours) in your browser. The SQLite database (`./data/littlehours.db`) is automatically initialized and seeded on first request.

### Useful Scripts

```bash
npm run dev        # Start Next.js dev server
npm run build      # Build standalone production bundle
npm run typecheck  # Run TypeScript type checking
npm run lint       # Run ESLint
npm test           # Run Vitest unit test suite
```

---

## Environment Variables

All variables are optional. See [`.env.example`](.env.example) for defaults.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_BASE_PATH` | `/littlehours` | URL base path (baked at build time) so LittleHours can share port 443 alongside other apps. |
| `DATABASE_PATH` | `./data/littlehours.db` | Path to the SQLite database file (set to `/app/data/littlehours.db` in Docker). |
| `GOOGLE_PLACES_API_KEY` | *(empty)* | Optional Google Places API (New) key for live nearby parks, museums, and libraries. Falls back to curated mock outings when unset. |
| `LLM_PROVIDER` | `fallback` | Ranking & refinement provider: `fallback` (deterministic local), `gemini`, `anthropic`, or `openai`. |
| `LLM_API_KEY` | *(empty)* | API key for the chosen `LLM_PROVIDER`. |
| `LLM_MODEL` | *(provider default)* | Optional model override for the chosen `LLM_PROVIDER`. |
| `LLM_BASE_URL` | *(provider default)* | Optional custom base URL (useful for OpenAI-compatible local or proxy endpoints). |
| `DEFAULT_LAT` | `37.7749` | Fallback latitude when browser GPS is unavailable. |
| `DEFAULT_LNG` | `-122.4194` | Fallback longitude when browser GPS is unavailable. |
| `DEFAULT_CITY` | `San Francisco` | Fallback city label shown in the context strip. |

---

## Project Structure

```text
LittleHours/
├── deploy/
│   └── com.littlehours.app.plist   # Native macOS launchd LaunchAgent template
├── docs/
│   └── DEPLOYMENT.md               # Mac mini + Tailscale HTTPS self-hosting guide
├── public/
│   ├── icons/                      # PWA icons
│   └── sw.js                       # Service Worker
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── feedback/           # Log & rate completed activities
│   │   │   ├── health/             # GET /littlehours/api/health SQLite healthcheck
│   │   │   ├── history/            # Activity history log
│   │   │   ├── profile/            # Child profile & learned preferences
│   │   │   └── recommendations/    # Contextual recommendation & refinement endpoints
│   │   ├── layout.tsx
│   │   ├── manifest.ts             # Web App Manifest
│   │   └── page.tsx
│   ├── components/                 # Mobile-first UI components
│   ├── db/                         # Drizzle schema, SQLite init (WAL), & seed catalog
│   └── lib/                        # Weather, Places, age math, recommender & learning loop
├── Dockerfile                      # Multi-stage arm64/amd64 production image
├── docker-compose.yml              # Localhost-bound Docker Compose service
└── .env.example
```

---

## Self-Hosting on a Mac mini

Ready to deploy LittleHours privately on your Mac mini with automatic HTTPS via **Tailscale Serve** (so iPhone/Android PWA install and GPS work seamlessly)?

👉 **Read the full guide: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)**
