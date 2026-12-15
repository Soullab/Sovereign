#!/usr/bin/env bash
# New Work's kept conversation, against REAL PostgreSQL 16: storage, posture at save, receipts, deletion (alone, with the
# Work, with the writing), tombstones that hold no content, and the inspiration line kept only in Ordinary.
#
# Repeatable on any developer machine with PostgreSQL 16 binaries: it builds a throwaway cluster on loopback, applies every
# migration in database/migrations (twice, as the walk harness does; some legacy files refuse on a bare cluster), runs the
# probe, then stops the cluster and removes it. Fictional data only; loopback only; nothing leaves the machine.
#
#   bash tests/constitutional/ws-delete/dynamic/run-opening-conversation-pg16.sh
#   PGBIN=/path/to/pg16/bin PORT=54391 bash …     (defaults below)
set -euo pipefail
# PostgreSQL refuses to start on macOS without a valid locale ("postmaster became multithreaded during startup").
export LC_ALL="${LC_ALL:-en_US.UTF-8}"
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
PORT="${PORT:-54391}"
[ -x "$PGBIN/initdb" ] || { echo "PostgreSQL 16 not found at $PGBIN (set PGBIN)"; exit 2; }
D="$(mktemp -d "${TMPDIR:-/tmp}/ws-opening-probe.XXXXXX")"
cleanup() { "$PGBIN/pg_ctl" -D "$D/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$D"; }
trap cleanup EXIT
"$PGBIN/initdb" -D "$D/pg" -A trust -U fictional >/dev/null
"$PGBIN/pg_ctl" -D "$D/pg" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -w -l "$D/pg.log" start >/dev/null
P() { "$PGBIN/psql" -X -q -At -h 127.0.0.1 -p "$PORT" -U fictional "$@"; }
P -d postgres -c "CREATE DATABASE opening_probe" >/dev/null
for pass in 1 2; do
  # A glob (sorted), not $(ls), so a checkout path with a space still works.
  for f in "$ROOT"/database/migrations/*.sql; do P -d opening_probe -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || true; done
done
P -d opening_probe -c "ALTER TABLE members ADD COLUMN IF NOT EXISTS must_reset_password boolean DEFAULT false" >/dev/null
cd "$ROOT"
WS_DELETE_DYNAMIC=fictional-only DATABASE_URL="postgresql://fictional@127.0.0.1:$PORT/opening_probe" \
  ./node_modules/.bin/jest --ci --runInBand --verbose --coverage=false tests/constitutional/ws-delete/dynamic/openingConversation.probe.test.ts
