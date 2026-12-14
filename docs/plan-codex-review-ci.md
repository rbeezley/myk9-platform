# Plan: independent Codex review runs in GitHub Actions (MYK9-3041)

> **Status:** Active

## Why

The independent review gate needed the Mac: `pnpm qa:codex-review --post` and `post-review-gate.sh` only ran there, and the Mac's auto mode refused agent-run posts until the owner typed words. The owner was the bottleneck for every routine PR.

## What changed

- `.github/workflows/codex-review.yml` runs on `pull_request_target` when the `codex-review` label is added to a same-repo, non-draft PR. It runs the same `codex-review.sh --post` and `post-review-gate.sh` the Mac ran, from the base checkout, against a read-only checkout of the PR head.
- The evidence comment comes from `github-actions[bot]` and ends with a `Workflow run:` line (`post-review-gate.sh`, only inside GitHub Actions).
- `scripts/qa/workflow-evidence.ts` decides whether the gate may trust a bot comment: the named run must be `codex-review.yml` on `pull_request_target` (always the base branch's file), and that run must own an artifact named `review-evidence-<sha256 of the comment>`. Only the codex reviewer is accepted this way, never the `owner` override.
- The workflow uploads the artifact, then re-runs the base copy of `review-gate.ts` (a comment made with the workflow token does not trigger other workflows).

## How to use

1. Cloud thread pushes, waits for the PR to be ready, adds the label: `gh api -X POST repos/rbeezley/myk9-platform/issues/<n>/labels -f 'labels[]=codex-review'`.
2. Findings come back as a `Codex findings for <head>` comment, same as today. Fix, push, remove and re-add the label.
3. A usage-limit abort fails the run with "No verdict was recorded". Use agy or the fallback reviewer as before.

## Not changed

Round cap, convergence rule, owner overrides (owner or maintainer only), agent override scope (PR 5107), agy and fallback paths.

## Known limits

- Round 2+ narrowing in `codex-review.sh` trusts only owner/member comments, so bot rounds review the whole branch each time (more Codex use). Follow-up if tokens matter.
- The repo's AGENTS.md is switched off for the CI reviewer (`project_doc_max_bytes = 0`) so a PR cannot steer it; the verdict contract is passed as developer instructions.

## Testing

- `scripts/qa/workflow-evidence.test.ts`: forged author, wrong workflow, wrong event, wrong repo, edited body, missing or expired artifact, owner override never satisfied by the bot.
- `scripts/qa/codex-review-workflow.test.ts`: pins the trigger, same-repo condition, base-only scripts, secret holders, read-only Codex, step timeouts.
- `scripts/qa/post-review-gate.test.ts`: run line only inside GitHub Actions.
- First real run: a label on a harmless PR, then check the gate status turns green with the bot comment.

## Credential (owner decision, 2026-12-14)

The review signs in with the owner's ChatGPT login (the $20 plan), stored as the repo secret `CODEX_AUTH_JSON` (the contents of `~/.codex/auth.json` after `codex login`). The login can expire or be rotated; when a run fails with "Codex review did not complete", sign in again on the Mac and update the secret. Every string in the login file is also listed for `ci-gh-shim.sh`, which refuses to post any comment that contains one.

A bot comment that only withdraws (a verdict the codex tier rejects) counts even without an artifact, because it can only make the gate redder.
