/**
 * Carry a clean review across merge-only commits from the base branch
 * (MYK9-3166).
 *
 * The gate pins evidence to the exact head SHA. Merging `main` into a PR moves
 * the head, so a review that found nothing used to go stale even when the merge
 * touched none of the PR's own files (typically only the shared bundle-size
 * line or another PR's code). This module answers one question: is the current
 * head the reviewed head plus nothing but merges of the base branch that leave
 * the PR's own files untouched? If so, the review of the earlier head still
 * describes this head, and the gate may count it.
 *
 * THE RULE (all of it must hold, any doubt means no carry):
 *  1. The head has NO evidence of its own. Evidence for the exact head always
 *     decides alone, so a withdrawal or a fresh review is never outvoted.
 *  2. Walking the FIRST-parent chain from the head, every commit is a merge
 *     with exactly two parents, and its second parent is an ancestor of (or
 *     equal to) the base branch tip. A commit of the PR's own, or a merge of
 *     any other branch, ends the walk with no carry.
 *  3. The walk reaches a commit that has non-owner evidence within MAX_STEPS.
 *     The NEAREST such commit decides, so a later withdrawal on it still wins.
 *  4. The tree diff from that reviewed commit to the head touches none of the
 *     PR's changed files (nor a renamed-from path). The merge brought nothing
 *     into the PR's own files beyond what the reviewed head already had, which
 *     also rules out a conflict resolution or an edit hidden inside the merge.
 *  5. The PR's changed-file list is usable (complete), and the diff list is
 *     not at GitHub's 3000-file cap.
 *
 * Owner overrides are never carried: an override is the owner's call on one
 * exact head. Any error from GitHub means no carry (fail closed).
 */

export type CarryGhRunner = (args: string[]) => string;

/** Merge commits to look back through before giving up. */
export const MAX_CARRY_STEPS = 15;
/** GitHub's compare endpoint stops listing files at this count. */
export const COMPARE_FILE_CAP = 3000;

export interface CarryInput {
  repo: string;
  headSha: string;
  /** Branch name the PR targets (`gh pr view --json baseRefName`). */
  baseRefName: string | undefined;
  /** Short or full SHAs of every non-owner evidence line, any head. */
  reviewedHeads: readonly string[];
  /** True when evidence already exists for the exact head: never carry then. */
  hasEvidenceForHead: boolean;
  changedFiles: readonly string[];
  renamedFromFiles: readonly string[];
  fileListUnusable: boolean;
}

export interface CarryResult {
  /** Full SHA of the reviewed ancestor whose evidence is carried. */
  from: string;
}

function parents(run: CarryGhRunner, repo: string, sha: string): string[] {
  const out = run(['api', `repos/${repo}/commits/${sha}`, '--jq', '.parents | map(.sha) | .[]']);
  return out
    .split('\n')
    .filter(line => /^[0-9a-f]{40}$/.test(line.trim()))
    .map(l => l.trim());
}

function isAncestorOfBase(run: CarryGhRunner, repo: string, sha: string, base: string): boolean {
  const status = run([
    'api',
    `repos/${repo}/compare/${sha}...${encodeURIComponent(base)}`,
    '--jq',
    '.status',
  ]).trim();
  return status === 'ahead' || status === 'identical';
}

function matchesReviewed(sha: string, reviewedHeads: readonly string[]): boolean {
  return reviewedHeads.some(h => h.length >= 7 && sha.startsWith(h.toLowerCase()));
}

/** The files (and rename sources) that differ between `from` and `head`. */
function filesChangedSince(
  run: CarryGhRunner,
  repo: string,
  from: string,
  head: string
): string[] | undefined {
  const base = `repos/${repo}/compare/${from}...${head}`;
  if (run(['api', base, '--jq', '.status']).trim() !== 'ahead') return undefined;
  const files = run([
    'api',
    '--paginate',
    '--jq',
    '.files[] | .filename, (.previous_filename // empty)',
    `${base}?per_page=100`,
  ])
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  return files.length >= COMPARE_FILE_CAP ? undefined : files;
}

/** The reviewed ancestor to carry evidence from, or undefined for no carry. */
export function findCarriedHead(run: CarryGhRunner, input: CarryInput): CarryResult | undefined {
  if (input.hasEvidenceForHead || input.fileListUnusable) return undefined;
  if (!input.baseRefName || input.reviewedHeads.length === 0) return undefined;
  if (!/^[0-9a-f]{40}$/.test(input.headSha)) return undefined;
  try {
    let cur = input.headSha.toLowerCase();
    for (let step = 0; step < MAX_CARRY_STEPS; step += 1) {
      const [first, second, ...rest] = parents(run, input.repo, cur);
      if (!first || !second || rest.length > 0) return undefined;
      if (!isAncestorOfBase(run, input.repo, second, input.baseRefName)) return undefined;
      cur = first;
      if (matchesReviewed(cur, input.reviewedHeads)) {
        const changed = filesChangedSince(run, input.repo, cur, input.headSha);
        if (!changed) return undefined;
        const own = new Set([...input.changedFiles, ...input.renamedFromFiles]);
        return changed.some(file => own.has(file)) ? undefined : { from: cur };
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}
