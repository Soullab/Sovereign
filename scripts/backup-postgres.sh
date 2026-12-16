#!/bin/bash
umask 077
# MAIA Postgres Daily Backup Script
#
# Writes, per run (same timestamp):
#   maia_backup_<ts>.sql.gz          pg_dump of the application database
#   maia_roles_<ts>.sql.gz           cluster roles (pg_dumpall --roles-only --no-role-passwords)
#   <each>.sha256                    checksum sidecar
# The dump alone cannot be restored into a fresh cluster: object owners and
# grantees are cluster roles, which pg_dump does not carry. Restore order:
# roles file, then dump (the restore owner holds the full-loss procedure).
# Read-only against the database: never restarts or modifies it.

BACKUP_DIR="${BACKUP_DIR:-$HOME/MAIA-SOVEREIGN/database/backups}"
PG_CONTAINER="${PG_CONTAINER:-maia-postgres}"
PG_USER="${PG_USER:-soullab}"
PG_DB="${PG_DB:-maia_consciousness}"
RETENTION_DAYS=30
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/maia_backup_$TIMESTAMP.sql"
ROLES_FILE="$BACKUP_DIR/maia_roles_$TIMESTAMP.sql"

mkdir -p "$BACKUP_DIR"

checksum() { (cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256"); }

# Create backup
docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" "$PG_DB" > "$BACKUP_FILE" 2>/dev/null

if [ $? -eq 0 ] && [ -s "$BACKUP_FILE" ]; then
    gzip "$BACKUP_FILE"
    checksum "${BACKUP_FILE}.gz"
    echo "[$(date)] Backup created: ${BACKUP_FILE}.gz"
else
    echo "[$(date)] Backup FAILED"
    rm -f "$BACKUP_FILE"
    exit 1
fi

# Cluster roles, without passwords (passwords come from the secret store on restore).
if docker exec "$PG_CONTAINER" pg_dumpall -U "$PG_USER" --roles-only --no-role-passwords > "$ROLES_FILE" 2>/dev/null \
   && grep -q '^CREATE ROLE' "$ROLES_FILE"; then
    gzip "$ROLES_FILE"
    checksum "${ROLES_FILE}.gz"
    echo "[$(date)] Roles saved: ${ROLES_FILE}.gz"
else
    echo "[$(date)] Roles backup FAILED (database dump above is kept)"
    rm -f "$ROLES_FILE"
    ROLES_FAILED=1
fi

# Clean up old backups (keep last 30 days)
find "$BACKUP_DIR" \( -name "maia_backup_*.sql.gz" -o -name "maia_backup_*.sql.gz.sha256" \
                     -o -name "maia_roles_*.sql.gz" -o -name "maia_roles_*.sql.gz.sha256" \) \
     -mtime +$RETENTION_DAYS -delete

[ -z "${ROLES_FAILED:-}" ]
