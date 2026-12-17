/**
 * Carry a clean review across merge-only commits from the base branch
 * (MYK9-3166).
 *
 * The gate pins evidence to the exact head SHA. Merging `main` into a PR moves
 * the head, so a review that found nothing used to go stale even when the merge
 * touched none of the PR's own files (typically only the shared bundle-size
 * line or another PR's code). This module answers one question: is the current
 * head the reviewed head plus nothing but merges of the base branch that leave
 * the PR's own files untouched on BOTH sides? If so, the review of the earlier
 * head still describes this head, and the gate may count it.
 *
 * THE RULE (all of it must hold, any doubt means no carry):
 *  1. The head has NO evidence of its own. Evidence for the exact head always
 *     decides alone, so a withdrawal or a fresh review is never outvoted.
 *  2. Walking the FIRST-parent chain from the head, every commit is a merge
 *     with exactly two parents, and its second parent is an ancestor of (or
 *     equal to) the base branch tip. A commit of the PR's own, or a merge of
 *     any other branch, ends the walk with no carry.
 *  3. The walk reaches a commit that has carryable evidence within MAX_STEPS.
 *     The NEAREST such commit decides, so a later withdrawal on it still wins.
 *  4. PROTECTED files = what the PR changed at the reviewed commit, what it
 *     changes now, and rename sources. Two things must miss them: (a) what
 *     each merge brought in from the base (`first...second` per merge), so a
 *     conflict resolved by keeping the PR's side, which leaves the PR's tree
 *     unchanged while discarding newer base work, is refused; and (b) the tree
 *     diff from the reviewed commit to the head, so an edit hidden in a merge,
 *     or a reviewed file replaced by the base's version, is refused.
 *  5. Every file list must be complete. GitHub's compare endpoint returns at
 *     most COMPARE_FILE_CAP (300) files whatever the paging, so a list that
 *     reaches the cap may be cut short and is refused, as is an unusable PR
 *     file list.
 *
 * Owner overrides are never carried (withdrawals of them are: see
 * review-gate.ts). Any error from GitHub means no carry (fail closed).
 */

export type CarryGhRunner = (args: string[]) => string;

/** Merge commits to look back through before giving up. */
export const MAX_CARRY_STEPS = 15;
/** GitHub's compare endpoint lists at most 300 files, paging or not; reaching it means possibly cut short. */
export const COMPARE_FILE_CAP = 300;

export interface CarryInput {
  repo: string;
  headSha: string;
  /** Branch name the PR targets (`gh pr view --json baseRefName`). */
  baseRefName: string | undefined;
  /** Short or full SHAs of every carryable evidence line (not a positive owner override), any head. */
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

/** The file names and rename sources in `from...to`; undefined when the list may be cut short. */
function filesInCompare(
  run: CarryGhRunner,
  repo: string,
  from: string,
  to: string
): string[] | undefined {
  const records = run([
    'api',
    '--paginate',
    '--jq',
    '(.files // [])[] | [.filename, (.previous_filename // "")] | @tsv', // pages past the first may carry commits only
    `repos/${repo}/compare/${encodeURIComponent(from)}...${encodeURIComponent(to)}?per_page=100`,
  ])
    .split('\n')
    .filter(line => line.trim() !== '');
  if (records.length >= COMPARE_FILE_CAP) return undefined;
  return records.flatMap(line => line.split('\t').filter(Boolean));
}

function isAheadOf(run: CarryGhRunner, repo: string, from: string, to: string): boolean {
  return (
    run(['api', `repos/${repo}/compare/${from}...${to}`, '--jq', '.status']).trim() === 'ahead'
  );
}

/** The reviewed ancestor to carry evidence from, or undefined for no carry. */
export function findCarriedHead(run: CarryGhRunner, input: CarryInput): CarryResult | undefined {
  if (input.hasEvidenceForHead || input.fileListUnusable) return undefined;
  if (!input.baseRefName || input.reviewedHeads.length === 0) return undefined;
  if (!/^[0-9a-f]{40}$/.test(input.headSha)) return undefined;
  try {
    const incoming: string[] = [];
    let cur = input.headSha.toLowerCase();
    for (let step = 0; step < MAX_CARRY_STEPS; step += 1) {
      const [first, second, ...rest] = parents(run, input.repo, cur);
      if (!first || !second || rest.length > 0) return undefined;
      if (!isAncestorOfBase(run, input.repo, second, input.baseRefName)) return undefined;
      const brought = filesInCompare(run, input.repo, first, second);
      if (!brought) return undefined;
      incoming.push(...brought);
      cur = first;
      if (!matchesReviewed(cur, input.reviewedHeads)) continue;
      if (!isAheadOf(run, input.repo, cur, input.headSha)) return undefined;
      const sinceReview = filesInCompare(run, input.repo, cur, input.headSha);
      const reviewedPr = filesInCompare(run, input.repo, input.baseRefName, cur);
      if (!sinceReview || !reviewedPr) return undefined;
      const protectedFiles = new Set([
        ...input.changedFiles,
        ...input.renamedFromFiles,
        ...reviewedPr,
      ]);
      const touched = [...incoming, ...sinceReview].some(file => protectedFiles.has(file));
      return touched ? undefined : { from: cur };
    }
  } catch {
    return undefined;
  }
  return undefined;
}
