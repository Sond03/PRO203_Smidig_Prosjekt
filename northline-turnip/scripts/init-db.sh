#!/usr/bin/env bash
# Oppretter databasen fra bunnen av: rolle, tabeller, tilgangsregler og testdata.
# Bruk: ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres \
#       APP_PASSORD=northline ./scripts/init-db.sh
set -euo pipefail

ADMIN_URL="${ADMIN_URL:-postgres://postgres:postgres@localhost:5432/postgres}"
DB_NAVN="${DB_NAVN:-northline}"
APP_PASSORD="${APP_PASSORD:-northline}"
MAPPE="$(cd "$(dirname "$0")/.." && pwd)/db"

psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB_NAVN WITH (FORCE);"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE $DB_NAVN;"

DB_URL="${ADMIN_URL%/*}/$DB_NAVN"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -v app_passord="$APP_PASSORD" -f "$MAPPE/00_roller.sql"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$MAPPE/01_schema.sql"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$MAPPE/02_tilgang.sql"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$MAPPE/03_testdata.sql"

echo "Databasen $DB_NAVN er klar."
