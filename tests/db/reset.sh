#!/usr/bin/env bash
# Recreate the test database and apply stub + migrations.
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-54322} -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists nthlift_test" -c "create database nthlift_test" >/dev/null
for f in tests/db/supabase_stub.sql supabase/migrations/*.sql; do $P -d nthlift_test -f "$f" >/dev/null; done
echo "test database ready"
