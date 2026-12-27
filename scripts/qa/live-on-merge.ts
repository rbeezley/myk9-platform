/**
 * Files that are live the moment they merge (MYK9-3655). The app, database,
 * functions, guides and status page change only when someone deploys them, but
 * the support bot and the database export jobs run on a schedule from `main`
 * against the live project. After launch the tripwire keeps a PR touching them
 * behind the owner's OK. live-on-merge.test.ts fails when a scheduled job that
 * holds live secrets runs a file this list misses, or runs a command through a
 * package.json script. Not covered: what `pnpm install` brings those jobs
 * (dependencies and install hooks, from package.json and the lockfile).
 */
const LIVE_ON_MERGE_PATTERNS: readonly RegExp[] = [
  /^\.github\/workflows\/(support-triage|independent-database-[^/]+)\.yml$/,
  /^\.github\/actions\/(setup-backup-clients|report-scheduled-failure)\//,
  /^scripts\/(support-triage|backup)\//,
  /^supabase\/functions\/_shared\/askq\/supportPaymentPolicy\.ts$/,
];

export function liveOnMergeHits(files: readonly string[]): string[] {
  return files.filter(f => LIVE_ON_MERGE_PATTERNS.some(p => p.test(f)));
}
