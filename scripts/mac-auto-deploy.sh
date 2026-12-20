#!/usr/bin/env bash
set -euo pipefail

# Ensure Homebrew, Docker/Colima, and system tools are available under launchd
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

REPO_DIR="${LITTLEHOURS_DIR:-$HOME/projects/LittleHours}"
BRANCH="${LITTLEHOURS_BRANCH:-main}"

log() {
  printf '[%s] [littlehours-autodeploy] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

if [[ ! -d "$REPO_DIR/.git" ]]; then
  log "Repo directory not found at $REPO_DIR — skipping."
  exit 0
fi

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  log "Docker/Colima daemon not ready yet — skipping."
  exit 0
fi

cd "$REPO_DIR"

git fetch origin "$BRANCH" --quiet

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"

if [[ "$LOCAL_SHA" == "$REMOTE_SHA" ]]; then
  exit 0
fi

log "New commit detected on origin/$BRANCH: ${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7}"

git pull --ff-only origin "$BRANCH"

NEW_SHA="$(git rev-parse --short HEAD)"
export GIT_SHA="$NEW_SHA"

log "Rebuilding and recreating LittleHours containers (commit $NEW_SHA)..."
docker compose up -d --build --force-recreate

log "Deploy complete for commit $NEW_SHA."
