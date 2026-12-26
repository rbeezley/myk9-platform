#!/usr/bin/env bash
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

if [[ -f .qa-nightly.env ]]; then
  # The isolated preparation script supplies a unique app/HMR port here.
  source .qa-nightly.env
fi

# Browser projects for the route-health sweep. Comma-separated, matching project
# names in apps/myk9show/playwright.config.ts. Defaults to chromium so the
# blocking nightly job's behaviour is unchanged; the advisory cross-browser job
# in .github/workflows/nightly-health.yml overrides it.
NIGHTLY_HEALTH_PROJECTS="${MYK9_NIGHTLY_HEALTH_PROJECTS:-chromium}"

# Set to 'true' to run only the route-health sweep. The deterministic Vitest
# block is browser-independent, so re-running it once per browser would burn
# minutes to assert the same thing twice.
SKIP_VITEST="${MYK9_NIGHTLY_HEALTH_SKIP_VITEST:-false}"

project_args=()
IFS=',' read -ra requested_projects <<<"$NIGHTLY_HEALTH_PROJECTS"
for project in "${requested_projects[@]}"; do
  # Trim surrounding whitespace so 'webkit, mobile-safari' works too.
  project="${project#"${project%%[![:space:]]*}"}"
  project="${project%"${project##*[![:space:]]}"}"
  [[ -n "$project" ]] && project_args+=("--project=$project")
done

if [[ ${#project_args[@]} -eq 0 ]]; then
  echo "MYK9_NIGHTLY_HEALTH_PROJECTS resolved to no projects" >&2
  exit 2
fi

if [[ "$SKIP_VITEST" != 'true' ]]; then
  echo '=== Nightly health: deterministic Vitest ==='
  pnpm --dir apps/myk9show exec vitest run \
    src/test/unit/entryStore.multiClass.test.ts \
    src/test/services/APIErrorInterceptor.registrationRecovery.test.ts \
    src/hooks/useInfiniteScroll.performanceCaching.test.ts
fi

# MYK9-3582: sweep the built app, as the PR checks do. A cold dev server compiles each page on
# first visit, which failed healthy routes as blank or unsettled.
echo '=== Nightly health: build myK9Show ==='
NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}" pnpm --dir apps/myk9show build
export PLAYWRIGHT_APP_SERVER=preview

# walkRegressionCanaries pins walk-verified fixes (MYK9-730). Read-only. In CI it
# runs on the seeded isolated stack with MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true,
# where a canary with no qualifying row FAILS (MYK9-1467); without that flag it
# skips with a data-absent annotation.
echo "=== Nightly health: read-only route health + walk canaries (${NIGHTLY_HEALTH_PROJECTS}) ==="
pnpm --dir apps/myk9show test:e2e:clean \
  src/test/e2e/route-health-by-role.spec.ts \
  src/test/e2e/walkRegressionCanaries.spec.ts \
  "${project_args[@]}" --workers=1 --timeout=90000 --retries=0
