#!/usr/bin/env bash
# MYK9-3774: the offline, sync, reconnect and random draw specs that Nightly Show-Day Tests runs.
# Data and behavior specs only: a layout or screen-text spec does not belong in this list.
# Each entry must also be in REGRESSION_SPECS (playwright.ci.config.ts).
set -euo pipefail

if [[ "${MYK9_PLAYWRIGHT_REGRESSION_ENABLED:-}" != 'true' || "${MYK9_PLAYWRIGHT_REGRESSION_TARGET:-}" != 'isolated' ]]; then
  echo 'Refusing to run: these specs write rows. Use an isolated target only.' >&2
  exit 2
fi

SPECS=(
  src/test/e2e/show/atShowOfflineScoring.spec.ts
  src/test/e2e/show/atShowMultiDeviceOfflineSync.spec.ts
  src/test/e2e/show/uplinkOutageQueue.spec.ts
  src/test/e2e/show/failedWriteNoticePageChange.spec.ts
  src/test/e2e/show/channelFlapCadence.spec.ts
  src/test/e2e/offline-cold-boot.spec.ts
  src/test/e2e/offline-cold-boot-dogs.spec.ts
  src/test/e2e/offline-armband-labels.spec.ts
  src/test/e2e/myEntriesArmbandSync.spec.ts
  src/test/e2e/isolated/randomDrawJourney.spec.ts
)

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

pnpm exec tsx scripts/qa/verify-isolated-e2e-target.ts

PLAYWRIGHT_REGRESSION=true pnpm --dir apps/myk9show exec playwright test \
  --config=playwright.ci.config.ts \
  --fail-on-flaky-tests --workers=1 --retries=0 \
  "${SPECS[@]}"
