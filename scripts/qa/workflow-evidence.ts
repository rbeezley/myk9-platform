/**
 * MYK9-3041: review evidence posted by the Codex review workflow instead of a
 * person's machine. The gate normally trusts a `Review gate:` comment only from
 * an OWNER, MEMBER or COLLABORATOR. The workflow posts as `github-actions[bot]`
 * (association NONE), and ANY workflow in a same-repo PR can also comment as
 * that bot, so the author alone proves nothing. A bot comment counts only when
 * the comment ties itself to a run that is verifiably the real review workflow:
 *
 *   1. its body names a `Workflow run:` URL in this repository;
 *   2. GitHub says that run executed `.github/workflows/codex-review.yml` on the
 *      `pull_request_target` event. That event always runs the workflow file from
 *      the BASE branch, so a PR cannot edit how it is reviewed;
 *   3. that run owns an artifact named `review-evidence-<comment id>-<sha256 of
 *      this comment>`. Only the run itself can add artifacts to it, and the name
 *      carries the ORIGINAL comment's id, so a rogue workflow that quotes a real
 *      run URL, or reposts a genuine comment (even after the original was
 *      deleted, or on another PR), has no artifact that matches the new id.
 *
 * Bot evidence is accepted for the `codex` reviewer only and never for the
 * `owner` override, which stays an OWNER/MEMBER decision (review-gate.ts).
 * Errors from GitHub propagate (see verifyWorkflowEvidence) so the gate fails red.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REVIEW_WORKFLOW_PATH = /^\.github\/workflows\/codex-review\.yml(@refs\/heads\/main)?$/;
export const REVIEW_WORKFLOW_EVENT = 'pull_request_target';
export const WORKFLOW_BOT_LOGIN = 'github-actions[bot]';
const RUN_LINE =
  /^Workflow run: https:\/\/github\.com\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/actions\/runs\/(\d+)[ \t]*$/m;

export type WorkflowGh = (args: string[]) => string;

/** Trailing whitespace is dropped: the poster's shell strips it, the API may not. */
export function evidenceArtifactName(body: string, commentId: number | string): string {
  return `review-evidence-${commentId}-${createHash('sha256').update(body.trimEnd()).digest('hex')}`;
}

export function workflowRunOf(body: string): { repo: string; runId: string } | undefined {
  const match = RUN_LINE.exec(body);
  const repo = match?.[1];
  const runId = match?.[2];
  return repo && runId ? { repo, runId } : undefined;
}

interface RunInfo {
  path?: string;
  event?: string;
  repository?: { full_name?: string };
}
interface ArtifactList {
  artifacts?: Array<{ name?: string; expired?: boolean }>;
}

/**
 * True when the comment is proven to come from a real review run. False when it
 * is DEFINITIVELY not (wrong author, no run line, other workflow or event, no
 * matching artifact). THROWS when GitHub could not answer: a transient API error
 * must fail the whole evaluation, because treating it as "not evidence" would
 * silently drop a newer withdrawal and let an older clean comment stand.
 */
export function verifyWorkflowEvidence(
  run: WorkflowGh,
  repo: string,
  comment: { body: string; login?: string; id?: number }
): boolean {
  if (comment.id === undefined) return false;
  if (comment.login !== WORKFLOW_BOT_LOGIN) return false;
  if (!comment.body.startsWith('Review gate:')) return false;
  const named = workflowRunOf(comment.body);
  if (!named || named.repo.toLowerCase() !== repo.toLowerCase()) return false;
  let raw: string;
  try {
    raw = run(['api', `repos/${repo}/actions/runs/${named.runId}`]);
  } catch (error) {
    // A deleted run is definitive (not evidence); anything else is an outage.
    if (/HTTP 404|Not Found/i.test(String(error))) return false;
    throw error;
  }
  const info = JSON.parse(raw) as RunInfo;
  if (info.repository?.full_name?.toLowerCase() !== repo.toLowerCase()) return false;
  if (info.event !== REVIEW_WORKFLOW_EVENT) return false;
  if (!REVIEW_WORKFLOW_PATH.test(info.path ?? '')) return false;
  const list = JSON.parse(
    run(['api', `repos/${repo}/actions/runs/${named.runId}/artifacts?per_page=100`])
  ) as ArtifactList;
  const want = evidenceArtifactName(comment.body, comment.id);
  return (list.artifacts ?? []).some(a => a.name === want && a.expired !== true);
}

/** CLI for the workflow: print the artifact name for this run's newest bot evidence comment. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , flag, bodyFile, commentId] = process.argv;
  if (flag === '--artifact-name' && bodyFile && commentId && /^\d+$/.test(commentId)) {
    process.stdout.write(`${evidenceArtifactName(readFileSync(bodyFile, 'utf8'), commentId)}\n`);
  } else {
    console.error('usage: workflow-evidence.ts --artifact-name <comment-body-file> <comment-id>');
    process.exitCode = 2;
  }
}
