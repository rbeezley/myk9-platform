# CI-gated staging and explicit production releases

## Current pre-launch mode

Until real users are onboarded, myK9Show deploys on demand. Since 2026-09-23
`apps/myk9show/vercel.json` sets `git.deploymentEnabled: false`, so Vercel's Git
integration builds neither `main` nor pull-request branches for the app: merging
changes nothing live, and there are no app preview URLs (use `pnpm dev:show`).
About 26 merges a day had been spending the Hobby deployment quota, and a Pro
month billed build-minute overage.

Production moves only when someone runs
[`deploy-myk9show.yml`](../../.github/workflows/deploy-myk9show.yml) (Actions tab →
**Deploy myK9Show**, or `gh workflow run deploy-myk9show.yml`):

1. It picks the newest `main` commit whose `CI` push run succeeded (or the
   `commit_sha` input, which must also have a green `main` CI run).
2. It runs `vercel pull` / `vercel build` in Actions and uploads the output with
   `vercel deploy --prebuilt --prod`: one Vercel deployment, no Vercel build
   minutes. The upload runs through `scripts/qa/vercel-deploy-prebuilt.sh`
   with the CLI's `--debug` on. If an attempt fails (the CLI has hung about five
   minutes and died with `fetch failed`), the run log shows the last 200 lines, each cut to 500 characters,
   of that attempt's debug output, the step waits 30 seconds and tries once
   more without rebuilding, and a second failure fails the step (MYK9-2605). Only a failure that printed no deployment URL is retried, because a URL on stdout means a deployment exists: a non-zero exit with a URL, or an exit 0 without exactly one URL, fails the step at once with no second publish. After a failed step, check what production serves (`https://myk9show.com/build-sha.txt`) before running again, and start a fresh **Deploy myK9Show** run without `rebuild_live`, which skips the publish when production already serves the commit. Re-running the failed run repeats its inputs, so a run dispatched with `rebuild_live` would publish again.
   A successful run prints no debug output.
3. It fails unless the deployment is READY, owns `myk9show.com`, and the domain
   serves the same `index-*.js` as `myk9-platform-myk9show.vercel.app`.

The run summary names the deployed commit and how many `main` commits it
leaves out. It uses the repository `VERCEL_TOKEN` / `VERCEL_ORG_ID` /
`VERCEL_PROJECT_ID` secrets; if a run fails at `vercel pull`, check that the
token has not expired. To go back to deploy-on-merge, delete the `git` block
from `apps/myk9show/vercel.json`. MYK9-44 replaces this workflow with the
CI-gated path below.

**Probe the custom domain, never only the default alias.** On 2026-09-15
`myk9show.com` served a bundle four days behind `main` while
`myk9-platform-myk9show.vercel.app` was current (MYK9-546); the domain had
caught up by 2026-09-17 with no Vercel setting touched, and the cause was not
established. So a "is my fix live?" check must fetch `https://myk9show.com/`
and crawl its chunk graph for a string that exists only in the change
(LESSONS `deploy-probe-unique-string`), and if the two hosts ever serve
different `index-*.js` hashes, that divergence is the finding to record on
MYK9-546 before closing anything else.

The CI-gated process below is **dormant**. `STAGING_RELEASE_ENABLED` is unset,
so `deploy-staging.yml` is skipped on every run, and the protected
`staging-release` / `guides-release` refs are frozen at `5975adadb`
(2026-07-27), 700+ commits behind `main`. Do not use `staging-release` as
evidence of anything. Enabling the path is [MYK9-44](https://linear.app/myk9-platform/issue/MYK9-44),
sequenced with the Stripe live cutover (MYK9-11); it should be re-enabled only
after the Vercel staging environment and production approval gates are ready.

## Launch-ready release process

The repository has two separate release paths:

1. A successful `main` push run of `CI` triggers
   [`deploy-staging.yml`](../../.github/workflows/deploy-staging.yml). That
   workflow checks the exact CI `head_sha` and advances only the protected
   `staging-release` and `guides-release` refs. Vercel Git branch tracking owns
   the resulting deployments. The automatic workflow has no Vercel token.
2. An operator starts [`deploy-production.yml`](../../.github/workflows/deploy-production.yml)
   with a full SHA and accepted staging evidence. An unprivileged preflight
   verifies main reachability, successful main CI, and SHA/evidence agreement
   before the protected `production` environment can read deployment secrets.

## Automatic staging promotion

Set the repository variable `STAGING_RELEASE_ENABLED=true` only after the
protected refs and Vercel branch tracking are configured. The workflow is
serialized and skips an older successful CI SHA when a newer successful main
run is available, advances both release refs atomically, then waits for both
Vercel records to report READY (or the explicit `Skipped - Not affected` result)
and for their immutable deployment URLs and public domains to respond before
releasing the concurrency lock. It updates exactly these refs:

- `staging-release` → Vercel app staging environment
- `guides-release` → Vercel guides production branch

A same-SHA workflow rerun reuses an existing exact deployment record only when
the corresponding protected release ref already points to that SHA. A ref that
still needs updating must produce fresh post-promotion deployment evidence.

The CI workflow runs only for `main` pushes and pull requests, so release-ref
updates do not satisfy the main-CI promotion condition or recurse into another
promotion.

## Production release

Use the Actions tab to run **Release Production** with:

- `commit_sha`: the full 40-character SHA reachable from `main`;
- `staging_deployment_id`: the accepted READY staging deployment identifier;
- `staging_deployment_sha`: the SHA recorded by that staging deployment.

The workflow fails before deployment when the SHA is abbreviated, unreachable
from `main`, missing successful main CI evidence, or does not match staging
evidence. The Vercel check also requires the accepted deployment to be READY,
carry that SHA, own `staging.myk9show.com`, and serve that public domain before
production deployment begins. The Vercel token exists only in the
approval-protected `production` environment job.

## Required external configuration

The operator must configure and verify these outside the repository before
enabling automatic promotion:

- Vercel app custom `staging` environment tracking `staging-release`;
- Vercel guides project production branch tracking `guides-release`;
- protected GitHub `staging-release` and `guides-release` refs;
- protected GitHub `production` environment reviewers;
- `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and `VERCEL_TOKEN` scoped to the
  protected production environment.

Do not restore a repository-level Vercel production token to make automatic
promotion work. If external configuration is incomplete, leave
`STAGING_RELEASE_ENABLED` false and keep production releases disabled.

## Rollback

To stop automatic promotion, set `STAGING_RELEASE_ENABLED=false`. To stop
production releases, disable or remove the protected production environment
approval path. Do not re-enable Vercel Git deployment from `main` as a shortcut;
that would bypass the release gates.

Run `pnpm qa:go-live:phase1` for local source verification and
`pnpm qa:go-live:phase1:test` for its fixture tests. These commands do not
contact Vercel, GitHub, Supabase, or any other shared system.
