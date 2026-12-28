// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { relativePosix } from '@/test/utils/posixPath';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2709: a posted result reads "preliminary" until the judge initials. Review rounds found
 * result surfaces that keyed on posting alone, one screen at a time, so this guard closes the
 * class: every source file in the app, ringside or the edge functions that reads the posting stamp
 * (`results_released_at` and its spellings) or a posted-results view (public or authenticated)
 * must also reference the finality rule (`isResultFinal` from `@myk9/core`, or the initials
 * themselves), or sit on the allowlist below with the reason it displays no result. Comments do
 * not count either way. Test files are skipped.
 *
 * To fix a failure: if the file shows a result, mark it preliminary with `isResultFinal(posted,
 * initialled)`. Allowlist it only when it decides WHETHER results show, writes the stamp, or
 * feeds a screen that applies the rule itself (name that screen).
 */
const REPO = resolve(__dirname, '../../../../..');
const ROOTS = ['apps/myk9show/src', 'packages/ringside/src', 'supabase/functions'];

const POSTING_STAMP =
  /results_released_at|resultsReleasedAt|resultsReleased\b|is_results_released|view_(?:public|authenticated)_entry_results/;
const FINALITY_RULE =
  /isResultFinal|judgeSignedOffAt|judge_signed_off_at|is_judge_signed_off|resultsFinal/;

const GATE = 'Decides whether results show (gate, filter or link); renders no result itself.';
const WRITE = 'Writes or clears the posting stamp.';
const AGGREGATE =
  'Aggregate counts and rates (Q rate, totals), not a per-result display; a count has no result to mark.';
const DATA = 'Data layer: reads or maps entry rows; the screens that show a result apply the rule.';
const STAFF =
  'Staff-only surface (secretary, judge or steward), who see the initials state on the Results tab.';

/** Repo-relative paths, with the reason each may read the posting stamp without the rule. */
const ALLOWLIST: Record<string, string> = {
  'apps/myk9show/src/hooks/queries/useAKCSubmissionData.ts': STAFF,
  'apps/myk9show/src/hooks/queries/useJudgeShowStats.ts': AGGREGATE,
  'apps/myk9show/src/hooks/queries/useMyLifetimeStats.ts': AGGREGATE,
  'apps/myk9show/src/hooks/queries/useShowStats.ts': AGGREGATE,
  'apps/myk9show/src/hooks/queries/useShowStatsAvailability.ts': `${GATE} Offers the Show Stats tab.`,
  'supabase/functions/_shared/askq/classAndTrialTools.ts': `${AGGREGATE} AskQ class summary counts.`,
  'apps/myk9show/src/services/database/entries/onlineReportRows.ts': `${GATE} Reads only the absent and withdrawn verdicts, to keep those dogs off a report.`,
  'apps/myk9show/src/services/database/entries/releasedShowResults.ts': DATA,
  'apps/myk9show/src/services/database/entries/search.ts': DATA,
  'apps/myk9show/src/services/database/entries/secretaryPostgrest.ts': DATA,
  'apps/myk9show/src/services/database/entries/serverHeldFlags.ts': DATA,
  'apps/myk9show/src/services/database/entries/userEntriesRead.ts': DATA,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.coldReadColumns.ts': DATA,
  'apps/myk9show/src/services/replication/classToSupabaseRow.ts': `${WRITE} Maps the class's stamp into a queued class write.`,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.ts': DATA,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.base.ts': DATA,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.sync.ts': DATA,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.withdraw.ts': DATA,
  'apps/myk9show/src/services/replication/ReplicatedEntriesTable.writes.ts': DATA,
  'apps/myk9show/src/components/results/resultsClassFilters.ts': GATE,
  'apps/myk9show/src/components/shows/tabs/classInfo.ts': `${GATE} Type only.`,
  'apps/myk9show/src/features/_shared/landing/showResults.ts': `${GATE} Links to the class results table, which marks preliminary.`,
  'apps/myk9show/src/features/at-show/leaderboard/nationalsLeaderboardInputs.ts': STAFF,
  'apps/myk9show/src/features/results-tab/useResultsTabData.ts': STAFF,
  'apps/myk9show/src/features/show-map/cockpit/useShowClassPaperwork.ts': STAFF,
  'apps/myk9show/src/hooks/queries/useShowClassProgress.ts': `${GATE} Scored counts for unposted classes.`,
  'apps/myk9show/src/hooks/mutations/useReleaseResults.ts': WRITE,
  'apps/myk9show/src/hooks/mutations/useUnreleaseResults.ts': WRITE,
  'apps/myk9show/src/hooks/notificationSnapshotSources.ts': `${GATE} Notifies that results are posted; the link opens a marked result.`,
  'apps/myk9show/src/hooks/useNotificationMonitor.ts': `${GATE} Notifies that results are posted; the link opens a marked result.`,
  'apps/myk9show/src/hooks/queries/releasedExhibitorResults.ts': `${GATE} Filters Past Results rows, which mark preliminary.`,
  'apps/myk9show/src/hooks/queries/useClassReleasedResults.ts':
    'Reads rows for the class results table, which marks preliminary.',
  'apps/myk9show/src/hooks/useVisibleResultFields.ts': `${GATE} Field visibility by class state.`,
  'apps/myk9show/src/pages/MyEntriesPage/modules/firstResultsPromptClass.ts': `${GATE} Picks the class for the result card, which marks preliminary.`,
  'apps/myk9show/src/features/premium/stylePicker/useLandingPreviewData.ts': `${GATE} Class list mapping for the manager's preview.`,
  'apps/myk9show/src/pages/ShowDetailsPage.publicClasses.ts': `${GATE} Class list mapping.`,
  'apps/myk9show/src/pages/ShowDetailsPage.tsx': `${GATE} Class list mapping and the Results badge count.`,
  'apps/myk9show/src/services/database/entries/publicReads.ts':
    'Public entry rows for the class results table and show pages, which mark preliminary.',
  'apps/myk9show/src/services/database/entries/userEntriesReplication.ts':
    'Maps the own-entries read; its consumers mark preliminary.',
};

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      return ['node_modules', 'dist', '__tests__', 'test'].includes(item.name) ? [] : walk(full);
    }
    return /\.tsx?$/.test(item.name) && !/\.(test|spec|d)\.tsx?$/.test(item.name) ? [full] : [];
  });
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function offenders(): string[] {
  return ROOTS.flatMap(root => walk(join(REPO, root)))
    .map(full => ({
      rel: relativePosix(REPO, full),
      code: stripComments(readFileSync(full, 'utf8')),
    }))
    .filter(({ rel }) => !rel.endsWith('/database.types.ts'))
    .filter(({ code }) => POSTING_STAMP.test(code) && !FINALITY_RULE.test(code))
    .map(({ rel }) => rel)
    .sort();
}

describe('result finality guard (MYK9-2709)', () => {
  const found = offenders();

  it('every reader of the posting stamp applies the finality rule or is allowlisted', () => {
    expect(found.filter(rel => !(rel in ALLOWLIST))).toEqual([]);
  });

  it('has no stale allowlist entries', () => {
    expect(Object.keys(ALLOWLIST).filter(rel => !found.includes(rel))).toEqual([]);
  });

  it('catches a display that keys on posting alone', () => {
    const sample = stripComments('const shown = Boolean(cls.resultsReleasedAt);');
    expect(POSTING_STAMP.test(sample) && !FINALITY_RULE.test(sample)).toBe(true);
  });
});
