#!/bin/sh
# Makes one encrypted backup of the whole online database.
# Needs: DB_URL (the database connection string) and BACKUP_PASSPHRASE. Both are secrets:
# on GitHub they are kept in Settings -> Secrets and never written in any file.
# Optional: OUT (folder, default ./backup-out), PG_DUMP (the pg_dump command to use).
set -eu
: "${DB_URL:?DB_URL is missing}"; : "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is missing}"
OUT="${OUT:-./backup-out}"; PG_DUMP="${PG_DUMP:-pg_dump}"
STAMP=$(date -u +%Y-%m-%d)
mkdir -p "$OUT"; TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# 1. everything in the app's tables (structure + records)
$PG_DUMP "$DB_URL" --format=custom --no-owner --no-privileges --schema=public --file="$TMP/app.dump"
# 2. the logins (emails and scrambled passwords), so people can sign in again after a restore
$PG_DUMP "$DB_URL" --format=custom --no-owner --no-privileges --data-only --table=auth.users --table=auth.identities --file="$TMP/logins.dump" || echo "note: logins not included"
# 3. a small list of how many records each table had, to check a restore
psql "$DB_URL" -At -c "select table_name || ' ' || (xpath('/row/n/text()', query_to_xml('select count(*) n from public.' || quote_ident(table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1" > "$TMP/counts.txt" 2>/dev/null || true
tar -C "$TMP" -czf "$TMP/bizdesk-$STAMP.tar.gz" $(cd "$TMP" && ls)
gpg --batch --yes --pinentry-mode loopback --symmetric --cipher-algo AES256 --passphrase "$BACKUP_PASSPHRASE" \
  --output "$OUT/bizdesk-$STAMP.tar.gz.gpg" "$TMP/bizdesk-$STAMP.tar.gz"
echo "Backup ready: $OUT/bizdesk-$STAMP.tar.gz.gpg ($(wc -c < "$OUT/bizdesk-$STAMP.tar.gz.gpg") bytes)"
