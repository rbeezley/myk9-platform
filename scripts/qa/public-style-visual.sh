#!/usr/bin/env bash
# MYK9-3366: compare the public show page, all eight styles, desktop and phone, between a base
# commit and this checkout. Baselines are made from the base on this machine; none are committed.
#
#   bash scripts/qa/public-style-visual.sh [base-ref]     (default: origin/main)
#
# Exit 0: every picture is identical. Non-zero: see apps/myk9show/playwright-report.
set -euo pipefail

base_ref="${1:-origin/main}"
root="$(git rev-parse --show-toplevel)"
spec="apps/myk9show/src/test/e2e/public-style-visual.spec.ts"
shots="apps/myk9show/src/test/e2e/__snapshots__/public-style-visual.spec.ts"
tmp="$(mktemp -d)"
trap 'git -C "$root" worktree remove --force "$tmp/base" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

export PUBLIC_STYLE_VISUAL=1
# Both runs read the same font files; see `fromFontCache` in the spec.
export PUBLIC_STYLE_FONT_CACHE="$tmp/fonts"
# Field Guide prints the site address on the page, so both runs serve from one port.
export PLAYWRIGHT_PORT=5388
export PLAYWRIGHT_BASE_URL=http://127.0.0.1:5388
# Every read is answered by the spec, so the backend address only has to exist and be local.
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-http://127.0.0.1:54321}"
export VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-visual-check-no-backend}"

run() {
  (cd "$1/apps/myk9show" &&
    pnpm exec playwright test public-style-visual --project=chromium --workers=1 --retries=0 --trace off "${@:2}")
}

git -C "$root" worktree add --detach "$tmp/base" "$base_ref"
(cd "$tmp/base" && pnpm install --frozen-lockfile >/dev/null && pnpm --filter "./packages/**" build >/dev/null)
mkdir -p "$tmp/base/$(dirname "$spec")"
cp "$root/$spec" "$tmp/base/$spec"

echo "Baselines from $base_ref"
run "$tmp/base" --update-snapshots

rm -rf "${root:?}/$shots"
mkdir -p "$(dirname "$root/$shots")"
cp -R "$tmp/base/$shots" "$root/$shots"

echo "Comparing this checkout"
run "$root"
