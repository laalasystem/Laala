#!/bin/sh
# Builds a fresh test database on a local PostgreSQL, runs the full setup twice
# (it must be safe to run again), then the security tests.
# Usage: PGHOST=/tmp/pg PGPORT=5433 tests/db/run.sh
set -e
cd "$(dirname "$0")/../.."
database/build.sh >/dev/null
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists bizdesk_test" -c "create database bizdesk_test" >/dev/null 2>&1
$P -d bizdesk_test -f tests/db/supabase-stub.sql >/dev/null
$P -d bizdesk_test -f database/setup.sql >/dev/null 2>&1
$P -d bizdesk_test -f database/setup.sql >/dev/null 2>&1 && echo "PASS: the database setup can be run twice"
$P -d bizdesk_test -t -A -f tests/db/security-test.sql 2>&1 | grep -vE "^[0-9a-f-]{36}$|^[0-9]{4}-[0-9]{2}-[0-9]{2}$|^(owner|device)$|^\{.*\}$" | grep -v '^$\|^SET\|^RESET\|^INSERT\|^UPDATE\|^CREATE\|^GRANT\|^admin_update_client\|^$'
