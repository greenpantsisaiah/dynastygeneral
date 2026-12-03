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
# MODE=baseline  record every current file as applied WITHOUT running it.
#                Only allowed while the ledger is empty (the files up to now
#                were applied by hand).
# MODE=apply     run pending files. Refuses on an empty ledger, so the first
#                run can never replay every migration.
# MODE=auto      what a merge to main runs: baseline while the ledger is
#                empty (the first run, when this job itself merges, while
#                0001..0020 were already applied by hand), apply after.
set -euo pipefail
# The URL holds the database password: never echo it. GitHub also masks it.
export PGOPTIONS="-c client_min_messages=warning"

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL secret is not set}"
MODE="${MODE:-check}"
DIR="${MIGRATIONS_DIR:-supabase/migrations}"
PSQL=(psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -X -q -t -A)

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
    for f in "${pending[@]}"; do record "$f" "$(sha256sum "$DIR/$f" | cut -d' ' -f1)"; echo "  recorded (not run): $f"; done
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
      psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -X -q --single-transaction \
        -f "$DIR/$f" \
        -c "insert into public.dg_applied_migrations (filename, sha256, applied_by)
            values ('$f', '$h', '${GITHUB_ACTOR:-unknown}:apply')"
      echo "  applied: $f"
    done
    ;;
  *) echo "Unknown MODE: $MODE"; exit 1 ;;
esac
