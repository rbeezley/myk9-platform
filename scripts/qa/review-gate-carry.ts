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
 *     with exactly two parents whose second parent is an ancestor of (or
 *     equal to) the base branch tip, or a carry-safe commit of the PR's own
 *     (see TEST-ONLY COMMITS). Any other commit of the PR's own, or a merge
 *     of any other branch, ends the walk with no carry.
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
 * TEST-ONLY COMMITS (MYK9-3308). A commit of the PR's own (one parent) may
 * also sit on the walk when every file it touches is CARRY-SAFE: a unit test
 * or spec the PR itself adds (not a guard test), a walkthrough clip script,
 * or a bundle allowance file (see carrySafe below). Such a commit
 * changes nothing the review judged, only how CI checks it or how much
 * precache room it gets. Rule 2 then reads "a base merge or a carry-safe
 * commit", and rule 4(b) relaxes to: the tree diff since the reviewed commit
 * may touch a protected file only when that file is carry-safe, not renamed,
 * and its patch neither deletes it, adds a skip, only, todo, fixme or failing
 * marker (chained or as an option), nor removes more test openers than it adds. What the base brought in must still
 * miss every protected file.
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
  /** Files the PR adds (GitHub status `added`); a test file carries only when listed here. */
  addedFiles: readonly string[];
  fileListUnusable: boolean;
}

/**
 * Files a commit of the PR's own may touch without voiding a clean review
 * (MYK9-3308). Deliberately a short allowlist, fail closed:
 *  - a unit test or spec under app or package source ONLY when the PR itself
 *    adds that file (absent on the base). Guard and contract tests live all
 *    over app source (review-tier.ts TEST_SUPPORT_PATTERN), so no name or
 *    directory list can tell an existing guard from an ordinary test; a test
 *    the PR adds guards nothing the base relies on. Editing an existing test
 *    still needs a fresh review. Guard directories and `*.source.test.*` stay
 *    out even when added, since a reviewed new guard must not change unseen.
 *  - a walkthrough clip script (records the guide videos; not a CI check);
 *  - a bundle allowance file (bounded by check-bundle-budget.js).
 * Never test helpers, fixtures, SQL, the walkthrough's stack guard, or
 * anything else under scripts/ or supabase/.
 */
const CARRY_SAFE_TEST =
  /^(apps|packages)\/[^/]+\/src\/(?:[^/]+\/)*[^/]+\.(test|spec)\.[cm]?[jt]sx?$/;
const GUARD_TEST =
  /^(apps|packages)\/[^/]+\/src\/(?:[^/]+\/)*(ci|security|rbac|database|architecture)\/|\.source\.test\.[cm]?[jt]sx?$/;
const CARRY_SAFE_OTHER: readonly RegExp[] = [
  /^apps\/myk9show\/src\/test\/e2e\/walkthrough\/clips\/[A-Za-z0-9]+\.ts$/,
  /^apps\/myk9show\/scripts\/bundle-allowances\/MYK9-\d+\.json$/,
];

/** True when `file` may change without voiding a clean review; `addedByPr` is the PR's added files. */
export function carrySafe(file: string, addedByPr: ReadonlySet<string>): boolean {
  if (CARRY_SAFE_OTHER.some(p => p.test(file))) return true;
  return addedByPr.has(file) && CARRY_SAFE_TEST.test(file) && !GUARD_TEST.test(file);
}

/**
 * An added line that turns a test off, marks it as failing, or narrows a run:
 * a chained modifier (`it.skip(`, `describe.only.each`), an alias (`xit(`), or
 * a Vitest options key (`{ skip: true }`, `{ todo: cond }`).
 */
const DISABLING_MARKER =
  /\.\s*(skip|only|todo|fixme|fails|fail|skipIf|runIf)\b|\b(xit|xtest|xdescribe|fit|fdescribe|ftest)\s*\(|\b(skip|only|todo|fails|fail)\s*:/;
/**
 * The opening of a test or suite: `it(`, `test(`, `it.each(`, `test.describe(`.
 * Matched without the title, so a declaration whose title sits on the next
 * line still counts.
 */
const TEST_OPENER = /\b(it|test|describe|suite|bench)(\s*\.\s*\w+)*\s*\(/g;

function openers(line: string): number {
  return line.match(TEST_OPENER)?.length ?? 0;
}

/**
 * True when a patch could switch tests off: an added disabling marker (see
 * above), or fewer test or suite openers added than removed (a case deleted,
 * single-line, multiline or parameterized). Renaming a test keeps the counts
 * level. GitHub's compare patches carry no file header, so every `-` or `+`
 * line is content.
 */
export function patchDisablesTests(patch: string): boolean {
  let added = 0;
  let removed = 0;
  for (const line of patch.split('\n')) {
    if (line.startsWith('+')) {
      if (DISABLING_MARKER.test(line)) return true;
      added += openers(line);
    } else if (line.startsWith('-')) {
      removed += openers(line);
    }
  }
  return removed > added;
}

interface FileChange {
  filename: string;
  previous: string;
  status: string;
  /** Undefined when GitHub left the patch out (binary or too large). */
  patch: string | undefined;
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

/** Every changed file in `from...to` with its patch; undefined when the list may be cut short. */
function changesInCompare(
  run: CarryGhRunner,
  repo: string,
  from: string,
  to: string
): FileChange[] | undefined {
  const records = run([
    'api',
    '--paginate',
    '--jq',
    '(.files // [])[] | {filename, previous_filename, status, patch} | @json',
    `repos/${repo}/compare/${encodeURIComponent(from)}...${encodeURIComponent(to)}?per_page=100`,
  ])
    .split('\n')
    .filter(line => line.trim() !== '');
  if (records.length >= COMPARE_FILE_CAP) return undefined;
  return records.map(line => {
    const r = JSON.parse(line) as Record<string, unknown>;
    if (typeof r.filename !== 'string' || typeof r.status !== 'string') {
      throw new Error('compare file record without a name or status');
    }
    return {
      filename: r.filename,
      previous: typeof r.previous_filename === 'string' ? r.previous_filename : '',
      status: r.status,
      patch: typeof r.patch === 'string' ? r.patch : undefined,
    };
  });
}

/**
 * A change a carried review may ride: carry-safe, not a rename, still present,
 * with a patch, and no test turned off.
 */
function harmlessTestChange(c: FileChange, addedByPr: ReadonlySet<string>): boolean {
  return (
    carrySafe(c.filename, addedByPr) &&
    c.previous === '' &&
    c.status !== 'removed' &&
    c.patch !== undefined &&
    !patchDisablesTests(c.patch)
  );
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
    const addedByPr = new Set(input.addedFiles);
    const harmless = (c: FileChange) => harmlessTestChange(c, addedByPr);
    let cur = input.headSha.toLowerCase();
    for (let step = 0; step < MAX_CARRY_STEPS; step += 1) {
      const [first, second, ...rest] = parents(run, input.repo, cur);
      if (!first || rest.length > 0) return undefined;
      if (second) {
        if (!isAncestorOfBase(run, input.repo, second, input.baseRefName)) return undefined;
        const brought = filesInCompare(run, input.repo, first, second);
        if (!brought) return undefined;
        incoming.push(...brought);
      } else {
        // A commit of the PR's own: only carry-safe test or allowance changes (MYK9-3308).
        const own = changesInCompare(run, input.repo, first, cur);
        if (!own || own.length === 0 || !own.every(harmless)) return undefined;
      }
      cur = first;
      if (!matchesReviewed(cur, input.reviewedHeads)) continue;
      if (!isAheadOf(run, input.repo, cur, input.headSha)) return undefined;
      const sinceReview = changesInCompare(run, input.repo, cur, input.headSha);
      const reviewedPr = filesInCompare(run, input.repo, input.baseRefName, cur);
      if (!sinceReview || !reviewedPr) return undefined;
      const protectedFiles = new Set([
        ...input.changedFiles,
        ...input.renamedFromFiles,
        ...reviewedPr,
      ]);
      if (incoming.some(file => protectedFiles.has(file))) return undefined;
      const touched = sinceReview.some(
        c => (protectedFiles.has(c.filename) || protectedFiles.has(c.previous)) && !harmless(c)
      );
      return touched ? undefined : { from: cur };
    }
  } catch {
    return undefined;
  }
  return undefined;
}
