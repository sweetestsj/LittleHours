#!/usr/bin/env bash
set -euo pipefail

LABEL="com.littlehours.autodeploy"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs"
LOG_PATH="$LOG_DIR/littlehours-autodeploy.log"
UID_NUM="$(id -u)"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DEPLOY_SCRIPT="$REPO_DIR/scripts/mac-auto-deploy.sh"

if [[ "${1:-}" == "--uninstall" ]]; then
  echo "Uninstalling $LABEL..."
  launchctl bootout "gui/$UID_NUM" "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "Removed $PLIST_PATH."
  exit 0
fi

if [[ ! -f "$DEPLOY_SCRIPT" ]]; then
  echo "Error: deploy script not found at $DEPLOY_SCRIPT" >&2
  exit 1
fi

chmod +x "$DEPLOY_SCRIPT"
mkdir -p "$PLIST_DIR" "$LOG_DIR"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${DEPLOY_SCRIPT}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>LITTLEHOURS_DIR</key>
    <string>${REPO_DIR}</string>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>StartInterval</key>
  <integer>60</integer>
  <key>StandardOutPath</key>
  <string>${LOG_PATH}</string>
  <key>StandardErrorPath</key>
  <string>${LOG_PATH}</string>
</dict>
</plist>
EOF

# Idempotent reload
launchctl bootout "gui/$UID_NUM" "$PLIST_PATH" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST_PATH"

echo "Installed and started $LABEL (polling every 60s)."
echo "Plist: $PLIST_PATH"
echo "Logs:  $LOG_PATH"
echo "To uninstall: bash $SCRIPT_DIR/install-mac-autodeploy.sh --uninstall"
