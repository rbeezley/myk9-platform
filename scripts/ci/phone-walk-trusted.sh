#!/usr/bin/env bash
# MYK9-3041: post-review-gate.sh skips its phone-width walk check whenever GH_BIN is
# stubbed (the workflow stubs it with gh-pr-shim.sh) unless PHONE_WALK_BIN is set.
# Pointing PHONE_WALK_BIN here keeps the check on, run from the TRUSTED base copy.
set -euo pipefail
exec node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  "$(cd "$(dirname "$0")/.." && pwd)/qa/phone-walk.ts" "$@"
