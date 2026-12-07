#!/usr/bin/env bash
# MYK9-2340: two-session proof that two item inserts into one cart both land and both
# count in the derived subtotal (20261206221900_myk9_2340_cart_totals_from_items.sql,
# docs/plan-cart-server-first.md testing item 3).
#
# Each item insert holds KEY SHARE on its cart through the foreign key, and the
# statement trigger then locks the cart to derive its totals. The lock order is forced:
#   A and B each BEGIN and take FOR KEY SHARE on the cart (what the FK check takes);
#   A inserts a line; B inserts a line; A commits; B commits.
# With FOR NO KEY UPDATE in derive_cart_totals, A's derive does not conflict with B's
# KEY SHARE, B's derive waits for A, and after A commits B's sum (a fresh statement)
# sees A's line: both inserts succeed and the subtotal counts both. With FOR UPDATE,
# A's derive waits on B's KEY SHARE and B's on A's, Postgres raises a deadlock, and
# this harness fails. Local loopback migrated database only.

set -Eeuo pipefail

DATABASE_URL="${MYK9_BEHAVIORAL_SQL_DATABASE_URL:-}"
# Same rule as run-behavioral-sql-tests.sh: any loopback port, no query string.
LOOPBACK_URL_RE='^postgresql://postgres:postgres@(127\.0\.0\.1|localhost):([0-9]{1,5})/postgres$'
if ! [[ "$DATABASE_URL" =~ $LOOPBACK_URL_RE ]] ||
  [ "${BASH_REMATCH[2]}" -lt 1 ] || [ "${BASH_REMATCH[2]}" -gt 65535 ]; then
  echo "FAIL: cart-totals concurrency tests require a local loopback database URL." >&2
  exit 1
fi
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE
if ! command -v psql >/dev/null 2>&1; then
  echo "FAIL: psql is required for cart-totals concurrency tests." >&2
  exit 1
fi
if ! psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atq -c 'SELECT 1' >/dev/null; then
  echo "FAIL: the exact local Supabase database is not reachable; no fixtures were written." >&2
  exit 1
fi

scratch_dir="$(mktemp -d "${TMPDIR:-/tmp}/myk9-cart-totals-concurrency.XXXXXX")"
pid_a=""
pid_b=""
fixtures_created=0
new_uuid() {
  # uuidgen is absent from some Linux images; the kernel source is not on macOS.
  if command -v uuidgen >/dev/null 2>&1; then uuidgen | tr '[:upper:]' '[:lower:]'
  else cat /proc/sys/kernel/random/uuid; fi
}

person_id="$(new_uuid)"
auth_id="$(new_uuid)"
club_id="$(new_uuid)"
show_id="$(new_uuid)"
trial_id="$(new_uuid)"
class_a="$(new_uuid)"
class_b="$(new_uuid)"
dog_id="$(new_uuid)"
cart_id="$(new_uuid)"
for fixture_id in "$person_id" "$auth_id" "$club_id" "$show_id" "$trial_id" "$class_a" \
  "$class_b" "$dog_id" "$cart_id"; do
  if [[ ! "$fixture_id" =~ ^[[:xdigit:]-]{36}$ ]]; then
    echo "FAIL: uuid generation returned an invalid test fixture ID." >&2
    exit 1
  fi
done
tag="myk9_2340_${cart_id:0:8}"

cleanup() {
  set +e
  { exec 3>&-; } 2>/dev/null
  { exec 4>&-; } 2>/dev/null
  for pid in "$pid_a" "$pid_b"; do
    if [ -n "$pid" ]; then
      kill "$pid" >/dev/null 2>&1
      wait "$pid" >/dev/null 2>&1
    fi
  done
  if [ "$fixtures_created" = "1" ]; then
    psql "$DATABASE_URL" -X >/dev/null 2>&1 <<SQL
DELETE FROM public.entry_carts WHERE id = '$cart_id';
DELETE FROM public.dog_registrations WHERE dog_id = '$dog_id';
DELETE FROM public.dogs WHERE id = '$dog_id';
DELETE FROM public.classes WHERE id IN ('$class_a', '$class_b');
DELETE FROM public.trials WHERE id = '$trial_id';
DELETE FROM public.shows WHERE id = '$show_id';
DELETE FROM public.clubs WHERE id = '$club_id';
DELETE FROM public.exhibitor_profiles WHERE auth_user_id = '$auth_id';
DELETE FROM public.people WHERE id = '$person_id';
DELETE FROM auth.users WHERE id = '$auth_id';
SQL
  fi
  rm -rf "$scratch_dir"
}
trap cleanup EXIT

fixtures_created=1
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 >/dev/null <<SQL
BEGIN;
INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('$person_id', 'MYK9-2340', 'Concurrency', '$person_id@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES ('$auth_id', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        '$person_id@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
-- A sign-up trigger may already have made the profile.
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT '$person_id', '$auth_id'
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = '$auth_id');
INSERT INTO public.clubs (id, name) VALUES ('$club_id', 'MYK9-2340 concurrency $club_id');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, pre_entry_fee,
                          default_judge_day_capacity)
VALUES ('$show_id', 'MYK9-2340 concurrency', 'AKC', current_date + 20, current_date + 21,
        '$club_id', 'published', (current_date - 10)::timestamptz,
        (current_date + 10)::timestamptz, 30, 125);
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES ('$trial_id', '$show_id', 'MYK9-2340 Trial', current_date + 20, 'AKC', 'Scent Work');
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  ('$class_a', '$trial_id', 'MYK9-2340 C1', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  ('$class_b', '$trial_id', 'MYK9-2340 C2', 'Interior', 'Novice', 'upcoming', 'manual', 25, NULL, false);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES ('$dog_id', 'MYK9-2340 Dog', 'D', 'Beagle', 'active', '$person_id');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('$dog_id', 'AKC', 'SR2340CC', true);
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at)
SELECT '$cart_id', ep.id, '$show_id', 'active', now() + interval '30 minutes'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '$auth_id';
COMMIT;
SQL

# One psql per session, fed through a FIFO so the steps interleave in the forced order.
mkfifo "$scratch_dir/a.in" "$scratch_dir/b.in"
psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 <"$scratch_dir/a.in" >"$scratch_dir/a.out" 2>&1 &
pid_a=$!
exec 3>"$scratch_dir/a.in"
psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 <"$scratch_dir/b.in" >"$scratch_dir/b.out" 2>&1 &
pid_b=$!
exec 4>"$scratch_dir/b.in"

# session_state <app_name>: "idle in transaction", "idle", "active:Lock", ... or "" if gone.
session_state() {
  psql "$DATABASE_URL" -X -Atq -c \
    "SELECT state || CASE WHEN state = 'active' THEN ':' || COALESCE(wait_event_type, '') ELSE '' END
     FROM pg_catalog.pg_stat_activity WHERE application_name = '$1' LIMIT 1;" 2>/dev/null || true
}

# wait_state <app_name> <state>: up to 10 seconds. Returns 1 on timeout (no exit: the
# caller decides, so a regression reaches the deadlock and the final checks report it).
wait_state() {
  local attempt=0
  while [ "$attempt" -lt 100 ]; do
    if [ "$(session_state "$1")" = "$2" ]; then return 0; fi
    attempt=$((attempt + 1))
    sleep 0.1
  done
  return 1
}

fail() {
  echo "FAIL: $1" >&2
  echo "── session A ──" >&2; cat "$scratch_dir/a.out" >&2 || true
  echo "── session B ──" >&2; cat "$scratch_dir/b.out" >&2 || true
  exit 1
}

key_share="SELECT 1 FROM public.entry_carts WHERE id = '$cart_id' FOR KEY SHARE;"
printf "SET application_name = '%s_a';\nBEGIN;\n%s\n" "$tag" "$key_share" >&3
printf "SET application_name = '%s_b';\nBEGIN;\n%s\n" "$tag" "$key_share" >&4
wait_state "${tag}_a" "idle in transaction" || fail "session A did not take KEY SHARE on the cart."
wait_state "${tag}_b" "idle in transaction" || fail "session B did not take KEY SHARE on the cart."

printf "INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents) VALUES ('%s', '%s', '%s', 3000);\n" \
  "$cart_id" "$dog_id" "$class_a" >&3
a_inserted=1
wait_state "${tag}_a" "idle in transaction" || a_inserted=0

printf "INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents) VALUES ('%s', '%s', '%s', 2500);\n" \
  "$cart_id" "$dog_id" "$class_b" >&4
# B's derive queues behind A's lock on the cart (or, on a regression, the pair deadlocks).
wait_state "${tag}_b" "active:Lock" || true

printf "COMMIT;\n" >&3
printf "COMMIT;\n" >&4
exec 3>&-
exec 4>&-
a_status=0
b_status=0
wait "$pid_a" || a_status=$?
pid_a=""
wait "$pid_b" || b_status=$?
pid_b=""

if [ "$a_inserted" != "1" ]; then
  fail "session A's insert waited on session B's KEY SHARE (derive_cart_totals must lock FOR NO KEY UPDATE)."
fi
if [ "$a_status" != "0" ] || [ "$b_status" != "0" ] ||
  grep -q "ERROR" "$scratch_dir/a.out" "$scratch_dir/b.out"; then
  fail "an insert failed (exit A=$a_status B=$b_status)."
fi

result="$(psql "$DATABASE_URL" -X -Atq -c \
  "SELECT (SELECT count(*) FROM public.entry_cart_items WHERE cart_id = '$cart_id') || ' ' ||
          c.subtotal_cents
   FROM public.entry_carts c WHERE c.id = '$cart_id';")"
if [ "$result" != "2 5500" ]; then
  fail "expected both lines and a 5500 subtotal, got '$result' (lines subtotal)."
fi
echo "PASS: two sessions inserting into one cart in the forced lock order both succeed; the subtotal counts both lines."
echo "CART TOTALS CONCURRENCY TESTS PASSED (local database only)"
