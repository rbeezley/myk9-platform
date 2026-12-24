#!/usr/bin/env bash
# Known-answer check for secret-scan.sh, run in CI before the real scan: a
# scanner that silently finds nothing looks exactly like a clean repository.
# The fake credentials are assembled at run time so this file does not trip it.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

random() { LC_ALL=C tr -dc "$1" </dev/urandom | head -c "$2" || true; }
b64url() { printf '%s' "$1" | base64 | tr -d '=\n' | tr '/+' '_-'; }

g() { git -C "$tmp" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"; }
commit() { g add -A && g commit -q -m "$1" && g rev-parse HEAD; }
scan() { (cd "$tmp" && bash "$here/secret-scan.sh" "$1" "$2" >"$tmp.log" 2>&1); }
expect() {
  local want=$1 label=$2 got=0
  scan "$3" "$4" || got=$?
  if [[ $got -ne $want ]]; then
    echo "secret-scan self-test FAILED: $label (exit $got, wanted $want)" >&2
    cat "$tmp.log" >&2
    exit 1
  fi
  echo "ok - $label"
}

g init -q -b main
echo hello >"$tmp/a.txt"
start=$(commit start)

echo world >>"$tmp/a.txt"
clean=$(commit clean)
expect 0 "an ordinary change passes" "$start" "$clean"

jwt="$(b64url '{"alg":"HS256","typ":"JWT"}').$(b64url '{"iss":"supabase","role":"service_role"}').$(random 'A-Za-z0-9' 43)"
previous=$clean
for case in "jwt|const serviceKey = '$jwt';" \
  "supabase-secret-key|key=sb_secret_$(random 'A-Za-z0-9' 32)" \
  "supabase-access-token|token=sbp_$(random 'a-f0-9' 40)"; do
  rule=${case%%|*}
  echo "${case#*|}" >"$tmp/leak.txt"
  added=$(commit add)
  expect 3 "a committed credential fails ($rule)" "$previous" "$added"
  # The exit code alone would still pass if this rule broke and another caught it.
  grep -Eq "RuleID:[^a-z]*$rule([^a-z-]|$)" "$tmp.log" || {
    echo "secret-scan self-test FAILED: expected rule $rule" >&2
    cat "$tmp.log" >&2
    exit 1
  }
  rm "$tmp/leak.txt"
  removed=$(commit remove)
  expect 3 "and still fails after a later commit deletes it" "$previous" "$removed"
  previous=$removed
done

# The remedy the failure message gives for a false positive, followed through a
# squash merge: the branch's commits, and their ids, never reach main.
g checkout -q -b fixture
echo "key=sb_secret_$(random 'A-Za-z0-9' 32)" >"$tmp/fixture.txt"
added=$(commit add)
expect 3 "a flagged fixture fails" "$previous" "$added"
sed -n 's/^.*Fingerprint: *[0-9a-f]\{40\}://p' "$tmp.log" >"$tmp/.gitleaksignore"
accepted=$(commit accept)
expect 0 "and passes once a later commit accepts it" "$previous" "$accepted"
g checkout -q main
g merge -q --squash fixture >/dev/null
squashed=$(commit squashed)
expect 0 "and still passes after a squash merge" "$previous" "$squashed"
echo "key=sb_secret_$(random 'A-Za-z0-9' 32)" >>"$tmp/fixture.txt"
second=$(commit second)
expect 3 "while another line of the same file is still flagged" "$squashed" "$second"
rm "$tmp/fixture.txt" "$tmp/.gitleaksignore"
previous=$(commit tidy)

# A credential typed into a merge conflict resolution is in no ordinary diff.
g checkout -q -b side
echo side >"$tmp/a.txt"
commit side >/dev/null
g checkout -q main
echo main >"$tmp/a.txt"
before_merge=$(commit main)
g merge -q side >/dev/null 2>&1 || true
echo "key=sb_secret_$(random 'A-Za-z0-9' 32)" >"$tmp/a.txt"
merged=$(commit merge)
expect 3 "a credential added while resolving a merge fails" "$before_merge" "$merged"

# A new branch reports no previous commit: all of its commits are scanned, not
# just the tip.
g update-ref refs/remotes/origin/main "$start"
g checkout -q -b new-branch "$start"
echo "key=sb_secret_$(random 'A-Za-z0-9' 32)" >"$tmp/leak.txt"
commit add >/dev/null
rm "$tmp/leak.txt"
tip=$(commit remove)
expect 3 "a new branch is scanned from where it left main" 0000000000000000000000000000000000000000 "$tip"

gone=1111111111111111111111111111111111111111
expect 3 "a rewritten branch is scanned from where it left main" "$gone" "$tip"
expect 2 "a rewritten main is an error, not a pass" "$gone" "$start"
rm -f "$tmp.log"
