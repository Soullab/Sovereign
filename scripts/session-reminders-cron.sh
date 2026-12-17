#!/bin/bash

# SESSION REMINDERS CRON SCRIPT
# Run this every 5-10 minutes to process session reminders
#
# Sends reminders to:
# - Clients: WhatsApp + SMS at 24h and 1h before
# - Practitioner (you): Telegram + SMS at 24h, 1h, and 15m before
#
# Setup (macOS launchd):
#   1. Copy the plist to ~/Library/LaunchAgents/
#   2. launchctl load ~/Library/LaunchAgents/life.soullab.session-reminders.plist
#
# Manual test:
#   ./scripts/session-reminders-cron.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# API endpoint - development uses localhost
API_URL="http://localhost:3005"

# Cron secret for authentication: read from the environment, never committed.
# The value formerly hard-coded here was rotated on 2026-11-30 (Soullab/Sovereign#2422).
# launchd: set CRON_SECRET under EnvironmentVariables in the plist, or export it before a manual run.
if [ -z "${CRON_SECRET:-}" ]; then
  echo "[$(date)] Error: CRON_SECRET is not set; refusing to call the cron endpoint." >&2
  exit 1
fi

echo "[$(date)] Running session reminders..."

# Call the cron endpoint
response=$(curl -s -w "\n%{http_code}" \
  -H "Authorization: Bearer $CRON_SECRET" \
  "$API_URL/api/cron/session-reminders")

http_code=$(echo "$response" | tail -n1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" = "200" ]; then
  echo "[$(date)] Success: $body"
else
  echo "[$(date)] Error ($http_code): $body"
fi
