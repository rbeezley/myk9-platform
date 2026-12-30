#!/usr/bin/env bash
# MYK9-3772: two-session proof that one retry key, sent at once for two entry forms, is
# recorded at most once (20261230211300_myk9_3772_refund_retry_key.sql).
#
# The enrollment lock serializes one key on ONE form only; a payment's key lives on
# show_payments and a refund's in private.enrollment_refund_keys. The core therefore locks
# the KEY (pg_advisory_xact_lock) before reading either table. The order is forced:
#   A: BEGIN; a $10 cash payment on form X with key K; holds its transaction open.
#   B: a $10 cash refund on form Y with the same key K.
# A watches B: B must wait on a lock while A is open, and after A commits B must be refused
# ("already used for a different refund"): one payment row, no refund key, form Y untouched.
# A lock taken on anything but the key lets B through at once, and this harness fails.
# Local loopback migrated database only.

set -Eeuo pipefail

DATABASE_URL="${MYK9_BEHAVIORAL_SQL_DATABASE_URL:-}"
# Same rule as run-behavioral-sql-tests.sh: any loopback port, no query string.
LOOPBACK_URL_RE='^postgresql://postgres:postgres@(127\.0\.0\.1|localhost):([0-9]{1,5})/postgres$'
if ! [[ "$DATABASE_URL" =~ $LOOPBACK_URL_RE ]] ||
  [ "${BASH_REMATCH[2]}" -lt 1 ] || [ "${BASH_REMATCH[2]}" -gt 65535 ]; then
  echo "FAIL: refund-key concurrency tests require a local loopback database URL." >&2
  exit 1
fi
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE
if ! command -v psql >/dev/null 2>&1; then
  echo "FAIL: psql is required for refund-key concurrency tests." >&2
  exit 1
fi
if ! psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atq -c 'SELECT 1' >/dev/null; then
  echo "FAIL: the exact local Supabase database is not reachable; no fixtures were written." >&2
  exit 1
fi

new_uuid() {
  # uuidgen is absent from some Linux images; the kernel source is not on macOS.
  if command -v uuidgen >/dev/null 2>&1; then uuidgen | tr '[:upper:]' '[:lower:]'
  else cat /proc/sys/kernel/random/uuid; fi
}

club_id="$(new_uuid)"
show_id="$(new_uuid)"
trial_id="$(new_uuid)"
payer_x="$(new_uuid)"
payer_y="$(new_uuid)"
form_x="$(new_uuid)"
form_y="$(new_uuid)"
key="$(new_uuid)"
for fixture_id in "$club_id" "$show_id" "$trial_id" "$payer_x" "$payer_y" "$form_x" "$form_y" \
  "$key"; do
  if [[ ! "$fixture_id" =~ ^[[:xdigit:]-]{36}$ ]]; then
    echo "FAIL: uuid generation returned an invalid test fixture ID." >&2
    exit 1
  fi
done
app_a="myk9_3772_a_${key:0:8}"
app_b="myk9_3772_b_${key:0:8}"
scratch_dir="$(mktemp -d "${TMPDIR:-/tmp}/myk9-refund-key-concurrency.XXXXXX")"
pid_a=""
pid_b=""
fixtures_created=0

cleanup() {
  set +e
  for pid in "$pid_a" "$pid_b"; do
    if [ -n "$pid" ]; then
      kill "$pid" >/dev/null 2>&1
      wait "$pid" >/dev/null 2>&1
    fi
  done
  if [ "$fixtures_created" = "1" ]; then
    psql "$DATABASE_URL" -X >/dev/null 2>&1 <<SQL
DELETE FROM private.enrollment_refund_keys WHERE enrollment_id IN ('$form_x', '$form_y');
DELETE FROM public.show_payments WHERE show_id = '$show_id';
DELETE FROM public.entries WHERE show_id = '$show_id';
DELETE FROM public.enrollments WHERE show_id = '$show_id';
DELETE FROM public.trials WHERE id = '$trial_id';
DELETE FROM public.shows WHERE id = '$show_id';
DELETE FROM public.clubs WHERE id = '$club_id';
DELETE FROM public.people WHERE id IN ('$payer_x', '$payer_y');
SQL
  fi
  rm -rf "$scratch_dir"
}
trap cleanup EXIT

fixtures_created=1
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 >/dev/null <<SQL
BEGIN;
INSERT INTO public.clubs (id, name) VALUES ('$club_id', 'MYK9-3772 concurrency $club_id');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES ('$show_id', 'MYK9-3772 concurrency', 'AKC', current_date, current_date + 1, '$club_id');
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('$trial_id', '$show_id', 'MYK9-3772 Trial', current_date, 'AKC', 'Scent Work',
        'America/Chicago');
INSERT INTO public.people (id, first_name, last_name)
VALUES ('$payer_x', 'Payer', 'X'), ('$payer_y', 'Payer', 'Y');
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
VALUES ('$form_x', '$show_id', '$payer_x', 'pending', 'cash'),
       ('$form_y', '$show_id', '$payer_y', 'pending', 'cash');
INSERT INTO public.entries (show_id, trial_id, registration_id, entry_status, payment_status,
                            payment_method, entry_fee)
VALUES ('$show_id', '$trial_id', '$form_x', 'submitted', 'pending', 'cash', 30),
       ('$show_id', '$trial_id', '$form_y', 'submitted', 'pending', 'cash', 30);
-- Form Y holds \$20, so a \$10 refund on it would be accepted without the key check.
SELECT private.record_enrollment_payment_core('$form_y', 'payment', 20, 'cash');
COMMIT;
SQL

# session_state <app_name>: "idle in transaction", "active:Lock", ... or "" when gone.
session_state() {
  psql "$DATABASE_URL" -X -Atq -c \
    "SELECT state || CASE WHEN state = 'active' THEN ':' || COALESCE(wait_event_type, '') ELSE '' END
     FROM pg_catalog.pg_stat_activity WHERE application_name = '$1' LIMIT 1;" 2>/dev/null || true
}

# wait_for <app_name> <state>: up to 10 seconds; 1 on timeout.
wait_for() {
  local tries=0
  while [ "$tries" -lt 100 ]; do
    [ "$(session_state "$1")" = "$2" ] && return 0
    sleep 0.1
    tries=$((tries + 1))
  done
  return 1
}

fail=0

# A: the payment with key K, held open until B has been seen waiting (or 10 s).
PGAPPNAME="$app_a" psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 >"$scratch_dir/a.out" 2>&1 <<SQL &
BEGIN;
SELECT private.record_enrollment_payment_core('$form_x', 'payment', 10, 'cash', NULL, NULL, NULL,
                                              '$key') IS NOT NULL;
-- A itself watches for B (a fresh stats snapshot every 0.1 s, at most 10 s), says whether B
-- was waiting on a lock while A held the key, and commits at once.
DO \$\$
BEGIN
  FOR i IN 1..100 LOOP
    PERFORM pg_catalog.pg_stat_clear_snapshot();
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity
                WHERE application_name = '$app_b' AND wait_event_type = 'Lock') THEN
      RAISE NOTICE 'B_WAITED_ON_LOCK';
      RETURN;
    END IF;
    PERFORM pg_catalog.pg_sleep(0.1);
  END LOOP;
END
\$\$;
COMMIT;
SQL
pid_a=$!

if ! wait_for "$app_a" 'active:Timeout'; then
  echo "FAIL: session A never reached its open transaction ($(session_state "$app_a"))." >&2
  fail=1
fi

# B: the refund with the same key on the other form.
PGAPPNAME="$app_b" psql "$DATABASE_URL" -X -At -v ON_ERROR_STOP=1 >"$scratch_dir/b.out" 2>&1 <<SQL &
SELECT private.record_enrollment_payment_core('$form_y', 'refund', 10, 'cash', NULL, NULL, NULL,
                                              '$key') IS NOT NULL;
SQL
pid_b=$!

status_a=0
wait "$pid_a" || status_a=$?
pid_a=""
status_b=0
wait "$pid_b" || status_b=$?
pid_b=""

if grep -q 'B_WAITED_ON_LOCK' "$scratch_dir/a.out"; then
  echo "PASS: B waited on the key lock while A was open"
else
  echo "FAIL: B did not wait on a lock while A held the key." >&2
  fail=1
fi

if [ "$status_a" = "0" ]; then
  echo "PASS: A recorded the payment"
else
  echo "FAIL: A did not record the payment:" >&2
  cat "$scratch_dir/a.out" >&2
  fail=1
fi
if [ "$status_b" != "0" ] &&
  grep -q "client_payment_id $key was already used for a different refund" "$scratch_dir/b.out"; then
  echo "PASS: B was refused after A committed"
else
  echo "FAIL: B was not refused for the reused key (exit $status_b):" >&2
  cat "$scratch_dir/b.out" >&2
  fail=1
fi

got="$(psql "$DATABASE_URL" -X -Atq -v ON_ERROR_STOP=1 -c "
  SELECT format('payments=%s refund_keys=%s y_returned=%s',
    (SELECT count(*) FROM public.show_payments WHERE client_payment_id = '$key'),
    (SELECT count(*) FROM private.enrollment_refund_keys WHERE client_payment_id = '$key'),
    (SELECT COALESCE(refund_amount, 0)::numeric(10, 2) FROM public.enrollments WHERE id = '$form_y'));")"
want='payments=1 refund_keys=0 y_returned=0.00'
if [ "$got" = "$want" ]; then
  echo "PASS: the key recorded money once ($got)"
else
  echo "FAIL: got $got, want $want" >&2
  fail=1
fi

if [ "$fail" != "0" ]; then
  echo "REFUND-KEY CONCURRENCY TESTS FAILED" >&2
  exit 1
fi
echo "REFUND-KEY CONCURRENCY TESTS PASSED"
