#!/usr/bin/env bash
# Apply database migrations from supabase/migrations to production, so nobody
# pastes SQL by hand (2026-12-02 email rebuild plan). Driven by
# .github/workflows/db-migrate.yml.
#
# Ledger: public.dg_applied_migrations (filename, sha256, applied_at). A file
# in the folder but not in the ledger is pending; pending files run in name
# order, each with ON_ERROR_STOP, and are recorded only after they succeed.
#
# MODE=check     connect, print the ledger and what is pending. Creates the
#                empty ledger table if missing; changes nothing else.
# MODE=baseline  record every current file as applied WITHOUT running it,
#                except a file whose tables are missing in the database (it
#                was never run): that one stays pending for apply. Only
#                allowed while the ledger is empty.
# MODE=apply     run pending files. Refuses on an empty ledger, so the first
#                run can never replay every migration.
# MODE=auto      what a merge to main runs: baseline while the ledger is
#                empty (the first run, when this job itself merges, while
#                0001..0020 were already applied by hand), apply after.
set -euo pipefail
# The URL holds the database password: never echo it, and never print raw
# psql stderr (a parse failure quotes part of the URL). GitHub only masks the
# full secret, so the password pieces are masked explicitly too.
export PGOPTIONS="-c client_min_messages=warning"

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL secret is not set}"
HELPER="$(dirname "${BASH_SOURCE[0]}")/db-url.py"
# Exit 3 = the template placeholder is still in the secret; the helper's
# stdout is then a fixed sentence with no secret in it.
rc=0; secrets=$(python3 -I "$HELPER" secrets 2>/dev/null) || rc=$?
if [ "$rc" -eq 3 ]; then echo "$secrets"; exit 1; fi
if [ "$rc" -ne 0 ]; then
  echo "SUPABASE_DB_URL could not be parsed (value not shown)"; exit 1
fi
while IFS= read -r s; do [ -n "$s" ] && echo "::add-mask::$s"; done <<<"$secrets"
if ! NORM_URL=$(python3 -I "$HELPER" normalize 2>/dev/null); then
  echo "SUPABASE_DB_URL could not be parsed (value not shown)"; exit 1
fi
echo "::add-mask::$NORM_URL"
RAW_DB_URL="$SUPABASE_DB_URL"
export SUPABASE_DB_URL="$NORM_URL"
unset secrets s NORM_URL

# Run psql with stderr captured. Output of failures is generic unless
# SHOW_SQL_ERRORS=1 (migration files), and then redacted of secrets and
# anything shaped like user@host.
run_psql() {
  local errf rc=0
  errf=$(mktemp)
  psql "$SUPABASE_DB_URL" "$@" 2>"$errf" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if [ "${SHOW_SQL_ERRORS:-0}" = 1 ]; then
      python3 -I "$HELPER" redact <"$errf" >&2 || true
    fi
    echo "psql failed (connection or SQL error; details withheld to keep the secret out of logs), exit code $rc" >&2
    # Connection failures (exit 2): print fixed-vocabulary facts only, so the
    # cause is readable without any text from the secret or from psql.
    if [ "$rc" -eq 2 ]; then
      SUPABASE_DB_URL="$RAW_DB_URL" python3 -I "$HELPER" diagnose <"$errf" >&2 || true
    fi
  fi
  rm -f "$errf"
  return "$rc"
}
MODE="${MODE:-check}"
DIR="${MIGRATIONS_DIR:-supabase/migrations}"
PSQL=(run_psql -v ON_ERROR_STOP=1 -X -q -t -A)

"${PSQL[@]}" -c "create table if not exists public.dg_applied_migrations (
  filename text primary key,
  sha256 text not null,
  applied_at timestamptz not null default now(),
  applied_by text not null
);
alter table public.dg_applied_migrations enable row level security;" >/dev/null

declare -A LEDGER=()
while IFS='|' read -r f h; do [ -n "$f" ] && LEDGER["$f"]="$h"; done \
  < <("${PSQL[@]}" -c "select filename || '|' || sha256 from public.dg_applied_migrations order by filename")

pending=()
for path in $(ls "$DIR"/*.sql | sort); do
  f=$(basename "$path")
  h=$(sha256sum "$path" | cut -d' ' -f1)
  if [ -z "${LEDGER[$f]+x}" ]; then
    pending+=("$f")
  elif [ "${LEDGER[$f]}" != "$h" ]; then
    echo "WARNING: $f changed after it was applied (edit a new migration instead)."
  fi
done

echo "Connected. Ledger has ${#LEDGER[@]} applied file(s); ${#pending[@]} pending."
for f in "${pending[@]}"; do echo "  pending: $f"; done

# Live schema check (incident #401 / #402, 2026-12-04). A file counts as
# applied only if the tables it creates exist. Baseline once assumed every
# file had been run by hand; 0017 never was, and the app logged "table not
# found" for a week. MISSING maps a file to the tables it creates that the
# database does not have.
declare -A LIVE=()
while IFS= read -r t; do [ -n "$t" ] && LIVE["$t"]=1; done \
  < <("${PSQL[@]}" -c "select lower(table_name) from information_schema.tables where table_schema = 'public'")
declare -A MISSING=()
while IFS=$'\t' read -r f t; do
  [ -z "$f" ] && continue
  if [ -z "${LIVE[$t]+x}" ]; then MISSING["$f"]="${MISSING[$f]:-}${MISSING[$f]:+ }$t"; fi
done < <(python3 -I "$(dirname "${BASH_SOURCE[0]}")/migration-tables.py" "$DIR"/*.sql)
drift=0
for f in "${!LEDGER[@]}"; do
  if [ -n "${MISSING[$f]+x}" ]; then
    echo "DRIFT: $f is in the ledger but its tables are missing: ${MISSING[$f]}"
    drift=1
  fi
done

record() {
  local f="$1" h="$2"
  "${PSQL[@]}" -c "insert into public.dg_applied_migrations (filename, sha256, applied_by)
    values ('$f', '$h', '${GITHUB_ACTOR:-unknown}:${MODE}') on conflict (filename) do nothing" >/dev/null
}

if [ "$MODE" = auto ]; then
  if [ "${#LEDGER[@]}" -eq 0 ]; then MODE=baseline; else MODE=apply; fi
  echo "auto -> $MODE"
fi

case "$MODE" in
  check) ;;
  baseline)
    if [ "${#LEDGER[@]}" -ne 0 ]; then echo "Baseline refused: the ledger already has rows."; exit 1; fi
    for f in "${pending[@]}"; do
      if [ -n "${MISSING[$f]+x}" ]; then
        echo "  NOT recorded: $f (tables missing: ${MISSING[$f]}); it stays pending, run mode=apply next"
        continue
      fi
      record "$f" "$(sha256sum "$DIR/$f" | cut -d' ' -f1)"; echo "  recorded (not run): $f"
    done
    ;;
  apply)
    if [ "${#LEDGER[@]}" -eq 0 ]; then
      echo "Apply refused: the ledger is empty. Run the workflow once with mode=baseline first."; exit 1
    fi
    for f in "${pending[@]}"; do
      echo "Applying $f"
      # One transaction per file, ledger row included: a failure leaves
      # nothing half-applied and the file stays pending. A file with its own
      # top-level BEGIN/COMMIT would break that, so it is refused.
      if grep -qiE '^[[:space:]]*(begin|commit|rollback)[[:space:]]*;' "$DIR/$f"; then
        echo "Refused: $f has its own BEGIN/COMMIT. The job wraps each file in one transaction; remove them."; exit 1
      fi
      h=$(sha256sum "$DIR/$f" | cut -d' ' -f1)
      SHOW_SQL_ERRORS=1 run_psql -v ON_ERROR_STOP=1 -X -q --single-transaction \
        -f "$DIR/$f" \
        -c "insert into public.dg_applied_migrations (filename, sha256, applied_by)
            values ('$f', '$h', '${GITHUB_ACTOR:-unknown}:apply')"
      echo "  applied: $f"
    done
    ;;
  *) echo "Unknown MODE: $MODE"; exit 1 ;;
esac

# A ledger row whose tables are gone is a fault the app will hit: fail the
# job so the workflow opens an incident instead of reporting green.
if [ "$drift" -ne 0 ]; then
  echo "Schema drift found (see DRIFT lines). Write a new idempotent migration that recreates the missing tables."
  exit 1
fi
