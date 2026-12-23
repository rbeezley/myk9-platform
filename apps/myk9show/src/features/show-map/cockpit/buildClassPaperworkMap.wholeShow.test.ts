/**
 * MYK9-3452: each class's paperwork now reads only that class's rows. These fixtures hold what
 * could make that differ from reading the whole show (ties, dogs that will not run, empty classes,
 * dirty rows), and the references below still read the whole show, so a fingerprint that moved
 * would turn an existing print "changed since printing".
 */
import { describe, expect, it, vi } from 'vitest';

import {
  buildPacketClasses,
  buildPacketEntries,
  buildPacketTrials,
} from '@/pages/secretary/ReportsPage/buildPacketData';
import { printedSheetRowsOf } from '@/test/fixtures/printedSheetRows';
import type { DbClass, DbEntry } from '@/types/database-mappings';

import { buildSheetDescriptorFromPrinted } from '../../../../../../supabase/functions/_shared/paperwork/printedSheet.ts';
import { buildClassPaperworkMap } from './buildClassPaperworkMap';
import { buildReportPaperworkDescriptor } from './buildReportPaperworkDescriptor';

// Records what each sheet build is handed: the shared builder sorts and scans all of it.
vi.mock(
  '../../../../../../supabase/functions/_shared/paperwork/printedSheet.ts',
  async importOriginal => {
    const actual =
      await importOriginal<
        typeof import('../../../../../../supabase/functions/_shared/paperwork/printedSheet.ts')
      >();
    return {
      ...actual,
      buildSheetDescriptorFromPrinted: vi.fn(actual.buildSheetDescriptorFromPrinted),
    };
  }
);

const trials = [
  { id: 'trial-1', trialDate: '2026-12-07' },
  { id: 'trial-2', trialDate: '2026-12-08' },
];

function makeClasses(count: number): DbClass[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `class-${i}`,
    trial_id: trials[i % 2]!.id,
    element: 'Container',
    level: 'Novice',
    section: i % 2 === 0 ? 'A' : 'B',
  })) as unknown as DbClass[];
}

const STATUSES = ['confirmed', 'withdrawn', 'scratched', 'absent', 'submitted', 'moved', null];

/** Rows for the first `filled` classes, interleaved so no class's rows sit together. */
function makeEntries(count: number, filled: number): DbEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `entry-${(i * 7919) % 100003}`,
    class_id: `class-${i % filled}`,
    dog_id: `dog-${i % 40}`,
    // Ties on run order and on armband, a suffixed armband, and missing values.
    armband: i % 11 === 0 ? null : i % 13 === 0 ? '12A' : String(100 + (i % 9)),
    run_order: i % 5 === 0 ? null : i % 4,
    entry_status: STATUSES[i % STATUSES.length],
    check_in_status: i % 19 === 0 ? 'pulled' : null,
    result_status: i % 3 === 0 ? 'qualified' : null,
    is_scored: i % 3 === 0,
    final_placement: i % 3 === 0 ? (i % 4) + 1 : null,
    search_time_seconds: i % 2 === 0 ? '42.31' : 42.31,
    total_faults: 0,
    dog: i % 23 === 0 ? null : { call_name: `Dog ${i % 40}`, breed: i % 6 === 0 ? '' : 'Beagle' },
  })) as unknown as DbEntry[];
}

describe('buildClassPaperworkMap, one class against the whole show (MYK9-3452)', () => {
  const classes = [
    ...makeClasses(12),
    { id: 'no-trial', trial_id: null } as unknown as DbClass,
    { id: 'unknown-trial', trial_id: 'trial-9' } as unknown as DbClass,
  ];
  // Classes 10 and 11 stay empty; the two stray rows belong to no class here.
  const entries = [
    ...makeEntries(240, 10),
    ...makeEntries(2, 1).map((entry, i) => ({
      ...entry,
      id: `stray-${i}`,
      class_id: i === 0 ? null : 'gone',
    })),
  ] as DbEntry[];
  const printedSheets = printedSheetRowsOf(
    classes,
    entries,
    trials.map(
      trial =>
        ({ id: trial.id, name: trial.id, date: trial.trialDate, registry_id: 'AKC' }) as never
    )
  );
  const map = buildClassPaperworkMap({
    showId: 'show-1',
    classes,
    trials,
    entries,
    printedSheets,
    records: [],
    returnTo: '',
    assignedJudges: [],
  });

  const wholeShow = {
    trials: buildPacketTrials(printedSheets.trials),
    classes: buildPacketClasses(printedSheets.classes),
    entries: buildPacketEntries(printedSheets.entries, printedSheets.trials, printedSheets.classes),
  };

  it.each(['check-in-sheet', 'scoresheet', 'results-sheet', 'result-labels'])(
    '%s fingerprints match a build from every row of the show',
    reportId => {
      let compared = 0;
      for (const classItem of classes) {
        if (!classItem.trial_id) continue;
        const scope = {
          kind: 'class' as const,
          showId: 'show-1',
          trialId: classItem.trial_id,
          classId: classItem.id,
        };
        const expected =
          reportId === 'check-in-sheet' || reportId === 'scoresheet'
            ? buildSheetDescriptorFromPrinted({ reportId, scope, ...wholeShow })
            : buildReportPaperworkDescriptor({
                reportId,
                scope,
                classes,
                entries,
                assignedJudges: [],
              });
        const actual = map.get(classItem.id)?.find(item => item.reportId === reportId);
        if (actual?.confirmation) compared += 1;
        const prints = expected && Object.keys(expected.coverage.subjectFingerprints).length > 0;
        expect(actual?.confirmation?.fingerprint).toBe(prints ? expected.fingerprint : undefined);
        expect(actual?.confirmation?.coverage).toEqual(prints ? expected.coverage : undefined);
      }
      expect(compared).toBe(10);
    }
  );

  it('reads each row a fixed number of times, however many classes the show has', () => {
    function work(classCount: number) {
      let reads = 0;
      const counted = <T extends object>(rows: T[]) =>
        rows.map(
          row =>
            new Proxy(row, {
              get(target, key, receiver) {
                reads += 1;
                return Reflect.get(target, key, receiver);
              },
            })
        );
      const showEntries = counted(makeEntries(240, classCount));
      const showClasses = counted(makeClasses(classCount));
      const printedRows = printedSheetRowsOf(showClasses, showEntries);
      vi.mocked(buildSheetDescriptorFromPrinted).mockClear();
      const result = buildClassPaperworkMap({
        showId: 'show-1',
        classes: showClasses,
        trials,
        entries: showEntries,
        printedSheets: printedRows,
        records: [],
        returnTo: '',
        assignedJudges: [],
      });
      expect(result.size).toBe(classCount);
      // The prepared packet rows are fresh objects the proxies cannot see, so count what the
      // sheet builds are handed instead.
      const handed = vi
        .mocked(buildSheetDescriptorFromPrinted)
        .mock.calls.reduce((sum, [input]) => sum + input.entries.length + input.classes.length, 0);
      return { reads, handed };
    }

    const few = work(8);
    const many = work(48);
    // Reading the whole show once per class would be about six times the work.
    expect(many.reads).toBeLessThan(few.reads * 1.5);
    expect(many.handed).toBeLessThan(few.handed * 1.5);
  });
});
