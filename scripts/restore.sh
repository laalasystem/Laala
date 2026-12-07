#!/bin/sh
# Puts a backup back into a database. Use a NEW, empty Supabase project (or a test database) first.
# Usage: DB_URL=... BACKUP_PASSPHRASE=... scripts/restore.sh bizdesk-2027-01-31.tar.gz.gpg
set -eu
: "${DB_URL:?DB_URL is missing}"; : "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is missing}"
FILE="${1:?give the backup file}"; PG_RESTORE="${PG_RESTORE:-pg_restore}"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
gpg --batch --yes --pinentry-mode loopback --decrypt --passphrase "$BACKUP_PASSPHRASE" --output "$TMP/b.tar.gz" "$FILE"
tar -C "$TMP" -xzf "$TMP/b.tar.gz"
[ -f "$TMP/logins.dump" ] && $PG_RESTORE --dbname="$DB_URL" --no-owner --no-privileges --data-only --disable-triggers "$TMP/logins.dump" || true
$PG_RESTORE --dbname="$DB_URL" --no-owner --no-privileges --clean --if-exists "$TMP/app.dump" || true
echo "Restored. Record counts at backup time:"; cat "$TMP/counts.txt" 2>/dev/null || true
