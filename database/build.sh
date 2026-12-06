#!/bin/sh
# Joins the parts into one file to paste into Supabase → SQL Editor (database/setup.sql).
cd "$(dirname "$0")"
{ echo "-- BizDesk database setup. Paste ALL of this into Supabase → SQL Editor → New query → Run."
  echo "-- Safe to run again: it only adds what is missing. Built from database/parts/ by build.sh."
  for f in parts/*.sql; do echo; echo "-- ===================== $f ====================="; cat "$f"; done; } > setup.sql
echo "Built database/setup.sql"
