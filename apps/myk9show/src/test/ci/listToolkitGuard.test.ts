// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { relativePosix } from '@/test/utils/posixPath';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-817: the list toolkit (components/list-toolkit) replaced the per-page
 * filter, search and bulk-bar controls. This guard fails when a page imports
 * one of the retired modules again, or hand-rolls a filter pill.
 *
 * Declared lists, not a scan that guesses: RETIRED_MODULES names every module
 * the toolkit replaced and deleted; EXEMPT_IMPORTERS is the (currently empty)
 * allowlist of files that may still import one, with a reason. Ringside and
 * judge lists are exempt from the toolkit (MYK9-816) but none of them imports a
 * retired module, so nothing is exempt today.
 *
 * Matching is on import specifiers (import/export-from, dynamic import,
 * require, vi.mock/doMock/importActual) with comments stripped first, so a
 * comment naming a module neither satisfies nor trips the guard.
 */
const SRC = resolve(__dirname, '../..');

/** Module paths relative to src/, no extension. */
const RETIRED_MODULES = [
  'components/common/FilterChips',
  'components/common/ListControls',
  'components/common/ResultsCount',
  'components/common/StatusFilter',
  'components/shows/browse/ShowSearchBar',
  'components/offline-checkin/CheckInSearchBar',
  'components/admin/users/UserFilters',
  'pages/admin/UserManagementStats',
  'pages/exhibitor/PaymentYearFilter',
  'components/classes/ClassManagementViewControls',
  'components/classes/ClassLifecyclePresetTiles',
  'components/entries/management/TrialClassFilters',
  'components/entries/management/EntryBulkActionMenu',
  'components/entries/management/EntryRegistrationSelectionToolbar',
  'pages/secretary/ResultsControlPage/BulkOperationsBar',
  'features/operational-views/SavedViewsControl',
  'features/operational-views/CopyViewLinkButton',
];

/** Source file (relative to src/) -> why it may import a retired module. */
const EXEMPT_IMPORTERS: Record<string, string> = {};

/**
 * Files that still carry aria-pressed, with the exact count. A filter pill is
 * a toolkit ListFilterBar / ListViewTabs job; every entry below is either a
 * genuine non-filter toggle or a filter row kept on purpose by owner decision.
 * A new file, or a changed count, fails until someone decides which it is.
 */
const ARIA_PRESSED_DECLARED: Record<string, { count: number; reason: string }> = {
  'features/show-map/cockpit/BulkStewardDialog.tsx': {
    count: 2,
    reason: 'job and volunteer choice in the Assign steward dialog (MYK9-2328), not a filter',
  },
  'features/show-map/cockpit/assignJudges/AssignJudgesChooser.tsx': {
    count: 2,
    reason: 'judge choice in the Assign judges panel (MYK9-3698), not a filter',
  },
  'features/show-map/cockpit/assignJudges/AssignJudgesPanel.tsx': {
    count: 2,
    reason: 'two-button All / No judge yet switch in the approved panel design (MYK9-3698)',
  },
  'features/show-map/cockpit/CockpitScheduleRow.tsx': {
    count: 1,
    reason: 'focus toggle on a schedule row, not a filter',
  },
  'components/shows/tabs/showResults/YourShowResults.tsx': {
    count: 1,
    reason:
      "which of the exhibitor's own dogs to show (MYK9-3365), the owner-approved mockup's buttons",
  },
  'features/at-show/AtShowScoresheetPage.tsx': { count: 1, reason: 'ringside scoring toggle' },
  'features/show-map/cockpit/FocusedClassScoring.tsx': {
    count: 1,
    reason: 'paper / phone choice on a class (MYK9-1971), a setting, not a filter',
  },
  'features/at-show/AtShowClassCardFooter.tsx': {
    count: 1,
    reason: 'favorite heart on a class card (MYK9-1506), a per-class toggle, not a filter',
  },
  'features/at-show/AtShowDogsPage.tsx': {
    count: 1,
    reason: 'favorite heart on a dog row (MYK9-1509), a per-dog toggle, not a filter',
  },
  'features/at-show/AtShowDogPage.tsx': {
    count: 1,
    reason: 'favorite heart on the dog page (MYK9-1509), a per-dog toggle, not a filter',
  },
  'pages/secretary/ReportsPage/TrialFinancialsCard.tsx': {
    count: 1,
    reason: 'picks which trial the Trial financials card shows (MYK9-1320), not a list filter',
  },
  'features/operational-views/EntryDisplayPresetControl.tsx': {
    count: 1,
    reason: 'display preset, not a filter',
  },
  'components/dogs/DogDetails/TrainingJournal/RichTextEditor.tsx': {
    count: 1,
    reason: 'text formatting toggle',
  },
  'components/common/ViewSwitch.tsx': {
    count: 1,
    reason:
      'choice of view of one list, not a filter: By dog / By day (MYK9-3365), Classes / Trials (MYK9-3463)',
  },
  'components/entries/management/PullReconciliationActions.tsx': {
    count: 2,
    reason: 'refund/denied decision, not a filter',
  },
  'components/announcements/CreateAnnouncementDialog.tsx': { count: 1, reason: 'form toggle' },
  'features/support/SupportTicketThread.tsx': {
    count: 2,
    reason:
      'operator chooses Reply or Private note before writing (MYK9-3201), a composer mode, not a filter',
  },
  'components/admin/users/BulkRoleEditPanel.tsx': { count: 1, reason: 'role chip in a form' },
  'components/entries/management/EnrollmentPartialPaymentDialog.tsx': {
    count: 1,
    reason:
      'how a part payment arrived, cash or check, with no default (MYK9-3189); a two-button choice, not a list',
  },
  'components/shows/RegistrationWorkflow/PaymentStep/ReceivedAsToggle.tsx': {
    count: 1,
    reason:
      'received as cash or check, inside a payment method choice (shared by both payment lists, MYK9-3131)',
  },
  'components/shows/RegistrationWorkflow/PaymentStep/PaymentOptionCard.tsx': {
    count: 1,
    reason: 'payment method choice card (MYK9-2020: shared by both payment lists)',
  },
  'pages/PricingPage.tsx': { count: 2, reason: 'billing period toggle' },
  'pages/secretary/ReportsPage/ReportPicker.tsx': {
    count: 2,
    reason:
      'per-report favorite star and the owner-approved All reports / My favorites switch (MYK9-3251); the open report row uses aria-current, not aria-pressed (MYK9-3317)',
  },
  'pages/secretary/ReportsPage/SelectedReportHeader.tsx': {
    count: 1,
    reason: 'Financial Report / Trial entries and fees view choice, not a list filter (MYK9-3251)',
  },
  'pages/admin/SystemHealth/ActiveUsersControls.tsx': {
    count: 1,
    reason: 'time window of the active-users chart (MYK9-3351), not a list filter',
  },
  'components/dogs/DogDetails/TitleTracking/TitleTrail.tsx': {
    count: 1,
    reason: 'picks which title on a trail shows its qualifying runs (MYK9-3363), not a filter',
  },
  'features/results-tab/CoinFlipDialog.tsx': {
    count: 1,
    reason: 'a dog in the tie order the coin flip decided (MYK9-1473), not a list filter',
  },
};

/** Files where a TabsTrigger label may carry a "(n)" count. None today. */
const TAB_COUNT_DECLARED: Record<string, string> = {};

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function allSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'node_modules' ? [] : allSourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

const SPECIFIER = /\b(?:from|import|require|mock|doMock|importActual)\s*\(?\s*['"]([^'"]+)['"]/g;

function importedModules(file: string, source: string): string[] {
  const out: string[] = [];
  for (const match of stripComments(source).matchAll(SPECIFIER)) {
    const spec = match[1];
    let target: string | null = null;
    if (spec.startsWith('@/')) target = spec.slice(2);
    else if (spec.startsWith('.')) target = relativePosix(SRC, resolve(dirname(file), spec));
    if (target) out.push(target.replace(/\.(tsx?|jsx?)$/, ''));
  }
  return out;
}

function findRetiredImports(
  files: Record<string, string>,
  retired: string[],
  exempt: Record<string, string>
): string[] {
  const hits: string[] = [];
  for (const [rel, source] of Object.entries(files)) {
    if (rel in exempt) continue;
    for (const mod of importedModules(join(SRC, rel), source)) {
      if (retired.includes(mod)) hits.push(`${rel} imports ${mod}`);
    }
  }
  return hits;
}

const ARIA_PRESSED = /\baria-pressed\b/g;
const TAB_COUNT = /<TabsTrigger\b[^>]*>[^<]*\(\s*(?:\{|\$\{)/g;

const files: Record<string, string> = Object.fromEntries(
  allSourceFiles(SRC).map(path => [relativePosix(SRC, path), readFileSync(path, 'utf8')])
);
// This file names every banned module in its own lists.
delete files['test/ci/listToolkitGuard.test.ts'];

describe('list toolkit guard (MYK9-817)', () => {
  it('no source or test file imports a retired per-page list control', () => {
    expect(findRetiredImports(files, RETIRED_MODULES, EXEMPT_IMPORTERS)).toEqual([]);
  });

  it('every retired module is really gone from disk', () => {
    const present = RETIRED_MODULES.filter(m =>
      [`${m}.tsx`, `${m}.ts`].some(p => {
        try {
          return statSync(join(SRC, p)).isFile();
        } catch {
          return false;
        }
      })
    );
    expect(present).toEqual([]);
  });

  it('the exempt allowlist names only files that still exist and import something retired', () => {
    for (const rel of Object.keys(EXEMPT_IMPORTERS)) {
      expect(files[rel], `${rel} is exempt but missing`).toBeDefined();
      expect(findRetiredImports({ [rel]: files[rel] }, RETIRED_MODULES, {}).length).toBeGreaterThan(
        0
      );
    }
  });

  it('the HealthBoardPrimitives FilterTabs export stays deleted', () => {
    const source = stripComments(files['pages/admin/SystemHealth/HealthBoardPrimitives.tsx']);
    expect(source).not.toMatch(/\bFilterTabs\b/);
  });

  it('aria-pressed appears only in declared files, with the declared count', () => {
    const actual: Record<string, number> = {};
    for (const [rel, source] of Object.entries(files)) {
      if (/\.(test|spec)\.tsx?$/.test(rel) || rel.startsWith('test/')) continue;
      const n = stripComments(source).match(ARIA_PRESSED)?.length ?? 0;
      if (n > 0) actual[rel] = n;
    }
    const declared = Object.fromEntries(
      Object.entries(ARIA_PRESSED_DECLARED).map(([f, d]) => [f, d.count])
    );
    expect(actual).toEqual(declared);
  });

  it('no TabsTrigger label carries a "(n)" count outside the declared list', () => {
    const offenders = Object.entries(files)
      .filter(([rel]) => !/\.(test|spec)\.tsx?$/.test(rel) && !(rel in TAB_COUNT_DECLARED))
      .filter(([, source]) => new RegExp(TAB_COUNT).test(stripComments(source)))
      .map(([rel]) => rel);
    expect(offenders).toEqual([]);
  });

  describe('known-answer fixtures (the guard can fail)', () => {
    const retired = ['components/common/FilterChips'];

    it('flags an alias import, a relative import and a vi.mock of a retired module', () => {
      const hits = findRetiredImports(
        {
          'pages/A.tsx': `import { FilterChips } from '@/components/common/FilterChips';`,
          'pages/B.tsx': `import { FilterChips } from '../components/common/FilterChips';`,
          'pages/C.test.tsx': `vi.mock('@/components/common/FilterChips', () => ({}));`,
          'pages/D.tsx': `export { FilterChips } from '@/components/common/FilterChips.tsx';`,
          'pages/E.tsx': `const m = await import('@/components/common/FilterChips');`,
        },
        retired,
        {}
      );
      expect(hits).toHaveLength(5);
    });

    it('ignores a comment or a string that merely names the module', () => {
      const hits = findRetiredImports(
        {
          'pages/A.tsx': `// import { FilterChips } from '@/components/common/FilterChips';\nconst x = 1;`,
          'pages/B.tsx': `/* from '@/components/common/FilterChips' */\nconst y = 2;`,
          'pages/C.tsx': `const s = 'components/common/FilterChips';`,
        },
        retired,
        {}
      );
      expect(hits).toEqual([]);
    });

    it('honours the exempt allowlist', () => {
      const hits = findRetiredImports(
        { 'pages/A.tsx': `import x from '@/components/common/FilterChips';` },
        retired,
        { 'pages/A.tsx': 'reason' }
      );
      expect(hits).toEqual([]);
    });

    it('the aria-pressed and tab-count patterns match real markup', () => {
      expect('<button aria-pressed={on}>').toMatch(new RegExp(ARIA_PRESSED));
      expect('<TabsTrigger value="a">Pending ({count})</TabsTrigger>').toMatch(
        new RegExp(TAB_COUNT)
      );
      expect('<TabsTrigger value="a">Pending ({`${n}`})').toMatch(new RegExp(TAB_COUNT));
      expect('<TabsTrigger value="a">Pending</TabsTrigger>').not.toMatch(new RegExp(TAB_COUNT));
    });
  });
});
