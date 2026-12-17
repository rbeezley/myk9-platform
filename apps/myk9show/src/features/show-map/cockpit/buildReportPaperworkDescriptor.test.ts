import { describe, expect, it } from 'vitest';

import type { ReportScope } from '@/lib/reports/types';
import {
  toSecretaryEntry,
  type SecretaryEntryRelations,
} from '@/services/database/entries/secretaryReadReplication';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import type { DbClass, DbEntry } from '@/types/database-mappings';

import { buildReportPaperworkDescriptor } from './buildReportPaperworkDescriptor';

// MYK9-1031: Reports fingerprints a print from `mapReplicatedEntryToDbRow` rows, while Results and
// Overview re-derive it from `toSecretaryEntry` rows. The same replicated entry must give the same
// fingerprint through both, or a print reads "Stale" the moment the secretary leaves Reports.
const CLASS = {
  id: 'class-1',
  trial_id: 'trial-1',
  element: 'Container',
  level: 'Novice',
  section: 'A',
  status: 'completed',
  judge_assignments: [
    { person_id: 'p1', status: 'confirmed', people: { first_name: 'Pat', last_name: 'Donovan' } },
  ],
  time_limit_seconds: 180,
  num_areas: 1,
  num_hides: 1,
} as unknown as DbClass;
const SCOPE: ReportScope = {
  kind: 'class',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
} as ReportScope;
const RELATIONS: SecretaryEntryRelations = {
  dogsMap: new Map(),
  classesMap: new Map(),
  armbandsByEntryId: new Map(),
  armbandsByDogId: new Map(),
  peopleMap: new Map(),
  enrollmentsMap: new Map(),
  trialsMap: new Map(),
  pullMetadataMap: new Map(),
};

function fingerprintsThroughBothReadPaths(patch: Record<string, unknown>) {
  const entry = {
    id: 'entry-1',
    classId: 'class-1',
    dogId: 'dog-1',
    showId: 'show-1',
    armband: '200',
    isScored: true,
    ...patch,
  } as unknown as ReplicatedEntry;
  const descriptorFor = (row: unknown) =>
    buildReportPaperworkDescriptor({
      assignedJudges: [],
      reportId: 'results-sheet',
      scope: SCOPE,
      classes: [CLASS],
      entries: [row as DbEntry],
    })?.fingerprint;
  return {
    reports: descriptorFor(mapReplicatedEntryToDbRow(entry, { dog: null })),
    results: descriptorFor(toSecretaryEntry(entry, RELATIONS)),
  };
}

describe('buildReportPaperworkDescriptor: one fingerprint whichever read path built the rows', () => {
  it.each([
    [
      'numeric results',
      { resultStatus: 'qualified', finalPlacement: 1, searchTimeSeconds: 42.31, totalFaults: 0 },
    ],
    [
      'NUMERIC columns held as strings',
      {
        resultStatus: 'qualified',
        finalPlacement: '1',
        searchTimeSeconds: '42.31',
        totalFaults: '0',
      },
    ],
    [
      'a trailing zero',
      { resultStatus: 'qualified', finalPlacement: 1, searchTimeSeconds: '45.50', totalFaults: 0 },
    ],
    [
      'a UKC element time',
      {
        resultStatus: 'qualified',
        finalPlacement: 1,
        searchTimeSeconds: 42.31,
        element_time_seconds: '42.50',
        totalFaults: 0,
      },
    ],
    [
      'no results yet',
      { resultStatus: null, finalPlacement: null, searchTimeSeconds: null, totalFaults: null },
    ],
  ])('%s', (_name, patch) => {
    const { reports, results } = fingerprintsThroughBothReadPaths(patch);
    expect(reports).toBeDefined();
    expect(results).toBe(reports);
  });
});

describe('buildReportPaperworkDescriptor: element time (MYK9-2090)', () => {
  const base = { resultStatus: 'qualified', finalPlacement: 1, searchTimeSeconds: 42.31 };

  it('a correction to the element time alone changes the fingerprint', () => {
    const a = fingerprintsThroughBothReadPaths({ ...base, element_time_seconds: 42.5 });
    const b = fingerprintsThroughBothReadPaths({ ...base, element_time_seconds: 43.5 });
    expect(a.results).not.toBe(b.results);
    expect(a.reports).not.toBe(b.reports);
  });

  it('an entry without an element time hashes as it did before the field existed', () => {
    const none = fingerprintsThroughBothReadPaths({ ...base, element_time_seconds: null });
    const absent = fingerprintsThroughBothReadPaths(base);
    expect(none.results).toBe(absent.results);
    const withElement = fingerprintsThroughBothReadPaths({ ...base, element_time_seconds: 42.5 });
    expect(withElement.results).not.toBe(absent.results);
  });

  it('result labels, which do not print the element time, ignore it', () => {
    const labelFingerprint = (elementTime: number | null) =>
      buildReportPaperworkDescriptor({
        assignedJudges: [],
        reportId: 'result-labels',
        scope: SCOPE,
        classes: [CLASS],
        entries: [
          mapReplicatedEntryToDbRow(
            {
              id: 'entry-1',
              classId: 'class-1',
              dogId: 'dog-1',
              showId: 'show-1',
              armband: '200',
              isScored: true,
              ...base,
              element_time_seconds: elementTime,
            } as unknown as ReplicatedEntry,
            { dog: null }
          ) as unknown as DbEntry,
        ],
      })?.fingerprint;
    expect(labelFingerprint(42.5)).toBeDefined();
    expect(labelFingerprint(42.5)).toBe(labelFingerprint(43.5));
    expect(labelFingerprint(42.5)).toBe(labelFingerprint(null));
  });
});

describe('buildReportPaperworkDescriptor: a lifecycle change alters the results sheet fingerprint', () => {
  const fingerprint = (reportId: string, patch: Record<string, unknown>) =>
    buildReportPaperworkDescriptor({
      assignedJudges: [],
      reportId,
      scope: SCOPE,
      classes: [CLASS],
      entries: [
        {
          id: 'entry-1',
          class_id: 'class-1',
          dog_id: 'dog-1',
          armband: '200',
          result_status: 'pending',
          entry_status: 'confirmed',
          check_in_status: 'checked-in',
          ...patch,
        } as unknown as DbEntry,
      ],
    })?.fingerprint;

  it('changes when a gate steward pulls a dog after a print', () => {
    expect(fingerprint('results-sheet', {})).not.toBe(
      fingerprint('results-sheet', { check_in_status: 'pulled' })
    );
  });

  it('changes when an entry is withdrawn', () => {
    expect(fingerprint('results-sheet', {})).not.toBe(
      fingerprint('results-sheet', { entry_status: 'withdrawn' })
    );
  });

  it('leaves the result labels unchanged by a lifecycle change', () => {
    expect(fingerprint('result-labels', {})).toBe(
      fingerprint('result-labels', { check_in_status: 'pulled' })
    );
  });
});

describe('buildReportPaperworkDescriptor: the results sheet fingerprints only the rows it prints', () => {
  const row = (id: string, patch: Record<string, unknown>) =>
    ({
      id,
      class_id: 'class-1',
      dog_id: `dog-${id}`,
      armband: '200',
      result_status: 'pending',
      entry_status: 'confirmed',
      check_in_status: 'checked-in',
      ...patch,
    }) as unknown as DbEntry;
  const fingerprint = (entries: DbEntry[]) =>
    buildReportPaperworkDescriptor({
      assignedJudges: [],
      reportId: 'results-sheet',
      scope: SCOPE,
      classes: [CLASS],
      entries,
    })?.fingerprint;

  it('ignores a draft entry, which is on no sheet', () => {
    expect(fingerprint([row('a', {})])).toBe(
      fingerprint([row('a', {}), row('b', { entry_status: 'draft' })])
    );
  });

  it('ignores a moved-up source row', () => {
    expect(fingerprint([row('a', {})])).toBe(
      fingerprint([row('a', {}), row('b', { entry_status: 'moved' })])
    );
  });

  it('changes when a withdrawn dog is added, since the sheet lists it', () => {
    expect(fingerprint([row('a', {})])).not.toBe(
      fingerprint([row('a', {}), row('b', { entry_status: 'withdrawn' })])
    );
  });
});

describe('buildReportPaperworkDescriptor: result finality (MYK9-2763)', () => {
  const POSTED = '2026-12-04T10:00:00Z';
  const INITIALLED = '2026-12-04T11:00:00Z';
  const scored = mapReplicatedEntryToDbRow(
    {
      id: 'entry-1',
      classId: 'class-1',
      dogId: 'dog-1',
      showId: 'show-1',
      armband: '200',
      isScored: true,
      resultStatus: 'qualified',
      finalPlacement: 1,
    } as unknown as ReplicatedEntry,
    { dog: null }
  ) as unknown as DbEntry;
  const fingerprint = (reportId: string, stamps: Partial<DbClass>) =>
    buildReportPaperworkDescriptor({
      assignedJudges: [],
      reportId,
      scope: SCOPE,
      classes: [{ ...CLASS, ...stamps } as DbClass],
      entries: [scored],
    })?.fingerprint;

  it('a results sheet printed preliminary goes stale when the judge initials, and again after Undo', () => {
    const preliminary = fingerprint('results-sheet', { results_released_at: POSTED });
    const final = fingerprint('results-sheet', {
      results_released_at: POSTED,
      judge_signed_off_at: INITIALLED,
    });
    const undone = fingerprint('results-sheet', {
      results_released_at: POSTED,
      judge_signed_off_at: null,
    });
    expect(final).not.toBe(preliminary);
    expect(undone).toBe(preliminary);
  });

  it('result labels, which print no title, ignore finality', () => {
    expect(
      fingerprint('result-labels', { results_released_at: POSTED, judge_signed_off_at: INITIALLED })
    ).toBe(fingerprint('result-labels', { results_released_at: POSTED }));
  });
});

describe('buildReportPaperworkDescriptor: a tie awaiting its coin flip prints unplaced (MYK9-3162)', () => {
  const row = (patch: Record<string, unknown>) =>
    ({
      id: 'entry-1',
      class_id: 'class-1',
      dog_id: 'dog-1',
      show_id: 'show-1',
      armband: 200,
      is_scored: true,
      result_status: 'qualified',
      search_time_seconds: 42.31,
      total_faults: 0,
      ...patch,
    }) as unknown as DbEntry;
  const fingerprint = (entry: DbEntry) =>
    buildReportPaperworkDescriptor({
      assignedJudges: [],
      reportId: 'results-sheet',
      scope: SCOPE,
      classes: [CLASS],
      entries: [entry],
    })?.fingerprint;

  it('hashes the laptop-placed unresolved tie as unplaced, the way the sheet prints it', () => {
    const printed = fingerprint(row({ final_placement: null, placement_tie: 'unresolved' }));
    const secretaryRead = fingerprint(
      row({
        final_placement: 1,
        placement_tie: 'unresolved',
        placement_unplaced_on_print: true,
      })
    );
    expect(printed).toBeDefined();
    expect(secretaryRead).toBe(printed);
  });

  it('still hashes a decided placement, so a recorded coin flip reads as changed', () => {
    const unplaced = fingerprint(
      row({ final_placement: 1, placement_tie: 'unresolved', placement_unplaced_on_print: true })
    );
    expect(fingerprint(row({ final_placement: 1, placement_tie: null }))).not.toBe(unplaced);
  });
});
