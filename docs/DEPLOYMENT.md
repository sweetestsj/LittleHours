# Self-Hosting LittleHours on a Mac mini

This guide walks through running **LittleHours** permanently on an always-on Mac mini (Apple Silicon or Intel) and accessing it privately over **HTTPS** from your iPhone or Android device via **Tailscale**.

---

## 1. Prerequisites & Configuration

Clone the repository onto your Mac mini:

```bash
git clone https://github.com/sweetestsj/LittleHours.git ~/LittleHours
cd ~/LittleHours
```

### Environment Variables (`.env`)

**LittleHours works out of the box with ZERO API keys.** Out of the box, it uses:
- **Open-Meteo** for free, no-key live weather.
- **Curated local mock outings** when `GOOGLE_PLACES_API_KEY` is unset.
- **Built-in deterministic fallback ranker** when `LLM_PROVIDER=fallback` (the default).

If you want to customize your default fallback city or optionally plug in Google Places / an LLM provider, copy `.env.example`:

```bash
cp .env.example .env
```

Edit `.env` as needed:

```env
# SQLite path (overridden to /app/data/littlehours.db inside Docker)
DATABASE_PATH=./data/littlehours.db

# Optional: Google Places API (New) for live nearby parks, museums & libraries
GOOGLE_PLACES_API_KEY=

# Optional: LLM provider for ranking & real-time free-text polish
# Supported: gemini | anthropic | openai | fallback
LLM_PROVIDER=fallback
LLM_API_KEY=
LLM_MODEL=
LLM_BASE_URL=

# Fallback coordinates when browser GPS is unavailable
DEFAULT_LAT=37.7749
DEFAULT_LNG=-122.4194
DEFAULT_CITY=San Francisco
```

---

## 2. Option A (Recommended): Docker Compose on Mac mini

Docker Compose gives you an isolated, reproducible runtime with automatic restarts, built-in healthchecks, and a persistent `./data` folder for SQLite.

### Prerequisites
- [Docker Desktop for Mac](https://www.docker.com/products/docker-desktop/) or [OrbStack](https://orbstack.dev/) (lightweight and fast on Apple Silicon).

### Start LittleHours

```bash
cd ~/LittleHours
mkdir -p data
docker compose up -d --build
```

> **Note:** `docker-compose.yml` binds the container port strictly to `127.0.0.1:4370:4370` (localhost only). This prevents exposing LittleHours directly on your local Wi-Fi/LAN while letting Tailscale Serve proxy it securely over HTTPS.

### Verify Health

```bash
# Check container status & Docker healthcheck
docker compose ps

# Hit the health endpoint directly
curl -s http://127.0.0.1:4370/littlehours/api/health
```

Expected response:

```json
{"status":"ok","db":"connected","version":"0.1.0","timestamp":"2026-12-03T12:00:00.000Z"}
```

### Updating LittleHours (Docker)

```bash
cd ~/LittleHours
git pull
docker compose up -d --build
```

View logs at any time:

```bash
docker compose logs -f littlehours
```

---

## 3. Option B: Native Node.js + macOS `launchd` (Zero Docker)

If you prefer not to run Docker on your Mac mini, you can run Next.js standalone directly under macOS `launchd`.

### Prerequisites
- Node.js 22+ (`brew install node@22`)
- Xcode Command Line Tools (`xcode-select --install`) for `better-sqlite3` native bindings if needed

### Build the Standalone Bundle

```bash
cd ~/LittleHours
npm ci
npm run build

# Copy static assets into the standalone directory (required by Next.js standalone)
cp -R public .next/standalone/public
cp -R .next/static .next/standalone/.next/static
mkdir -p data
```

### Install & Start the LaunchAgent

1. Copy the template plist to your user `LaunchAgents` folder:

   ```bash
   cp deploy/com.littlehours.app.plist ~/Library/LaunchAgents/com.littlehours.app.plist
   ```

2. Edit `~/Library/LaunchAgents/com.littlehours.app.plist`:
   - Replace every `YOUR_USERNAME` with your macOS username (`whoami`).
   - Confirm your Node binary path (`which node` — `/opt/homebrew/bin/node` on Apple Silicon, `/usr/local/bin/node` on Intel).
   - Optionally uncomment and fill in `GOOGLE_PLACES_API_KEY`, `LLM_PROVIDER`, and `LLM_API_KEY`.

3. Load and start the service:

   ```bash
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.littlehours.app.plist
   ```

4. Verify it is running:

   ```bash
   curl -s http://127.0.0.1:4370/littlehours/api/health
   ```

### Managing the `launchd` Service

```bash
# Restart after pulling updates & rebuilding
launchctl kickstart -k gui/$(id -u)/com.littlehours.app

# View logs
tail -f ~/Library/Logs/littlehours.out.log ~/Library/Logs/littlehours.err.log

# Stop and unload
launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.littlehours.app.plist
```

---

## 4. Private HTTPS Access via Tailscale (`tailscale serve`)

### Why HTTPS Matters for Mobile PWA & GPS
Both **iOS Safari** and **Android Chrome** require a **secure HTTPS context** for:
1. **PWA Installation ("Add to Home Screen")** and Service Worker registration.
2. **Browser GPS Geolocation (`navigator.geolocation`)** for local weather and nearby outings.

Accessing the Mac mini over plain `http://192.168.x.x:4370` will block geolocation and degrade PWA behavior. **Tailscale Serve** solves this in one command by automatically provisioning trusted Let's Encrypt TLS certificates for your Mac mini's private `.ts.net` domain.

### Setup Steps

1. Install [Tailscale](https://tailscale.com/download) on your Mac mini and your phone(s), signed into the same tailnet.
2. In the [Tailscale Admin Console](https://login.tailscale.com/admin/dns), ensure both **MagicDNS** and **HTTPS Certificates** are enabled.
3. On your Mac mini, proxy `https://` traffic at `/littlehours` on your tailnet to the local LittleHours server:

   ```bash
   tailscale serve --bg --set-path=/littlehours http://127.0.0.1:4370/littlehours
   ```

4. Verify the active serve configuration and copy your HTTPS URL:

   ```bash
   tailscale serve status
   ```

   You will see a private URL like:
   ```text
   https://<mac-mini-name>.<your-tailnet>.ts.net (tailnet only)
   |-- /littlehours proxy http://127.0.0.1:4370/littlehours
   ```

### Install as a Home-Screen PWA on Your Phone

- **iPhone (iOS Safari):**
  1. Open `https://<mac-mini-name>.<your-tailnet>.ts.net/littlehours` in Safari.
  2. Tap the **Share** button (square with up arrow).
  3. Scroll down and tap **Add to Home Screen** → **Add**.
- **Android (Chrome):**
  1. Open `https://<mac-mini-name>.<your-tailnet>.ts.net/littlehours` in Chrome.
  2. Tap the **⋮** menu → **Install app** (or **Add to Home Screen**).

### Why No App Login Is Needed for v1
- LittleHours only listens on `127.0.0.1:4370` on your Mac mini — it is unreachable from your home LAN or the public internet.
- `tailscale serve` restricts access strictly to authenticated devices in your private tailnet (e.g., your phone and your partner's phone).

---

## 5. Future Migration Path (Public / Shared Access + Auth)

If you later want to share LittleHours with babysitters, grandparents, or friends outside your Tailscale tailnet, **add an authentication layer before exposing it publicly**:

### Option 1: Cloudflare Tunnel + Cloudflare Access (Zero Code Changes)
Keep LittleHours bound to `127.0.0.1:4370` and publish it through a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) protected by **Cloudflare Access** (Zero Trust):
1. Run `cloudflared` on the Mac mini pointing your hostname (e.g. `littlehours.yourdomain.com`) to `http://127.0.0.1:4370`.
2. In Cloudflare Zero Trust → **Access → Applications**, create a Self-Hosted application for `littlehours.yourdomain.com`.
3. Add an Allow policy restricted to specific email addresses (one-time PIN via email or Google/Apple SSO).

No ports need to be opened on your home router, and no authentication code needs to be added to LittleHours.

### Option 2: Tailscale Funnel + Built-in Passcode Gate (1-Command Public Sharing)
LittleHours includes a built-in configurable passcode gate (`APP_PASSCODE=0208` by default) with brute-force rate limiting and 30-day signed `HttpOnly` session cookies — so you can safely share it over the public internet on Tailscale Funnel's default port 443 at `/littlehours` without adding an external reverse proxy:

```bash
tailscale funnel --bg --set-path=/littlehours http://127.0.0.1:4370/littlehours
tailscale funnel status
```

> **Why `/littlehours` is on both `--set-path` and the target URL:** Tailscale strips the `--set-path` prefix before forwarding unless the target URL includes the same path. Including `/littlehours` on `http://127.0.0.1:4370/littlehours` preserves the `/littlehours` prefix that Next.js `basePath` expects — and because LittleHours is mounted at `/littlehours`, any other app you already host at `/` on port 443 stays completely untouched.

Anyone visiting your public `https://<mac-mini-name>.<your-tailnet>.ts.net/littlehours` URL will be prompted at `/littlehours/unlock` for the family passcode before accessing the app or any API routes.

#### Changing or Disabling the Passcode
1. Edit `.env` in `~/LittleHours` and set your preferred passcode (or `APP_PASSCODE=off` if you only use private `tailscale serve` on your own tailnet):
   ```env
   APP_PASSCODE=your-new-passcode
   ```
2. Apply the change:
   ```bash
   docker compose up -d
   ```

> **Security Tip:** Before sharing your Tailscale Funnel URL widely, change `APP_PASSCODE` from the default `0208` to a custom family passcode and optionally set a random `APP_AUTH_SECRET` in `.env`.

---

## 6. SQLite Backup & Restore

LittleHours runs SQLite in **WAL (Write-Ahead Logging)** mode. Never back up a live WAL database with a plain `cp` command while the app is running, as that can capture an inconsistent snapshot.

### WAL-Safe Live Backup

Run SQLite's built-in `.backup` command (safe while LittleHours is running):

```bash
cd ~/LittleHours
sqlite3 ./data/littlehours.db ".backup './data/backup-$(date +%F).db'"
```

You can schedule this nightly with `cron` or a `launchd` timer and sync `./data/backup-*.db` to iCloud Drive, Time Machine, or off-site storage.

### Restore from Backup

1. Stop LittleHours:
   ```bash
   # If using Docker Compose:
   docker compose down

   # Or if using launchd:
   launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.littlehours.app.plist
   ```

2. Replace the database file and remove any stale WAL/SHM sidecar files:
   ```bash
   cd ~/LittleHours
   rm -f ./data/littlehours.db-wal ./data/littlehours.db-shm
   cp ./data/backup-YYYY-MM-DD.db ./data/littlehours.db
   ```

3. Restart LittleHours:
   ```bash
   # Docker Compose:
   docker compose up -d

   # Or launchd:
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.littlehours.app.plist
   ```

---

## 7. Auto-Deploy on Mac mini (`launchd` + Colima + Docker Compose)

To automatically pull and rebuild LittleHours within ~60 seconds whenever new commits land on `main`:

```bash
cd ~/projects/LittleHours && git pull && bash scripts/install-mac-autodeploy.sh
```

What this installs:
- LaunchAgent: `~/Library/LaunchAgents/com.littlehours.autodeploy.plist` (`RunAtLoad = true`, `StartInterval = 60`, survives reboots).
- Deploy script: `scripts/mac-auto-deploy.sh` (exits cleanly if Docker/Colima isn't ready yet; on new `origin/main` commits, fast-forwards and runs `docker compose up -d --build --force-recreate` with `GIT_SHA` baked into `/littlehours/api/health`).
- Logs: `~/Library/Logs/littlehours-autodeploy.log` (`tail -f ~/Library/Logs/littlehours-autodeploy.log`).

To uninstall:
```bash
bash ~/projects/LittleHours/scripts/install-mac-autodeploy.sh --uninstall
```
