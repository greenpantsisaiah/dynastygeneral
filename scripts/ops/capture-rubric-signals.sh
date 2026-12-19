#!/usr/bin/env bash
# Captures the rubric signal tables (player_signals, team_signals,
# player_health) into evals/fixtures/real-leagues/signals/rubric-signals.json, so
# replayed tests and Coach evals price players the way production does
# (VALUE_MODE "rubric" over these rows) instead of falling back to market
# values (#738). Read-only selects. Runs in capture-snapshot.yml.
#
# The URL holds the database password: never echo it and never print raw
# psql stderr (same handling as db-migrate.sh).
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning -c default_transaction_read_only=on"

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL secret is not set}"
HELPER="$(dirname "${BASH_SOURCE[0]}")/db-url.py"
rc=0; secrets=$(python3 -I "$HELPER" secrets 2>/dev/null) || rc=$?
if [ "$rc" -eq 3 ]; then echo "$secrets"; exit 1; fi
if [ "$rc" -ne 0 ]; then echo "SUPABASE_DB_URL could not be parsed (value not shown)"; exit 1; fi
while IFS= read -r s; do [ -n "$s" ] && echo "::add-mask::$s"; done <<<"$secrets"
if ! NORM_URL=$(python3 -I "$HELPER" normalize 2>/dev/null); then
  echo "SUPABASE_DB_URL could not be parsed (value not shown)"; exit 1
fi
echo "::add-mask::$NORM_URL"

OUT="${1:-evals/fixtures/real-leagues/signals/rubric-signals.json}"
TMP="$(mktemp)"
SQL="select json_build_object(
  'player_signals', (select coalesce(json_agg(t order by t.player_id), '[]'::json) from player_signals t),
  'team_signals', (select coalesce(json_agg(t order by t.team), '[]'::json) from team_signals t),
  'player_health', (select coalesce(json_agg(t order by t.player_id), '[]'::json) from player_health t)
)"
if ! psql "$NORM_URL" -v ON_ERROR_STOP=1 -At -c "$SQL" >"$TMP" 2>/dev/null; then
  echo "rubric signal capture failed (psql error not shown: it can quote the URL)"; exit 1
fi
node scripts/ops/format-rubric-signals.mjs "$TMP" "$OUT"
rm -f "$TMP"
