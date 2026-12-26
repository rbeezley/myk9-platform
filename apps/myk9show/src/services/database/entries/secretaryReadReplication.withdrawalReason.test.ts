import { describe, expect, it } from 'vitest';
import { classifyEntryRemoval } from '@/features/payments/pullReconciliation';
import { resolveAKCTrialSecretaryReportPolicy } from '@/features/organization-forms/akcTrialSecretaryReportPolicy';
import { removalSummaryLine } from '@/components/entries/management/removalSummaryLine';
import { mapSecretaryEntryToEntryManagementEntry } from '@/hooks/useEntryManagementData';
import { mapCatalogEntryFields } from '@/lib/reports/catalogFields';
import type { ReportDbEntry, ReportEntry } from '@/lib/reports/types';
import { toSecretaryEntry } from './secretaryReadReplication';
import { buildReplicatedEntryStatusUpdate } from './entryStatusUpdate';
import { mergeStoredSecretaryEntries } from './secretaryStoredRows';

// MYK9-2741: the withdrawal reason code comes from the device's own replicated row, so it is
// there offline (no side-read metadata) and before a queued Withdraw has synced.
const relations = {
  dogsMap: new Map(),
  classesMap: new Map(),
  armbandsByEntryId: new Map(),
  armbandsByDogId: new Map(),
  peopleMap: new Map(),
  enrollmentsMap: new Map(),
  trialsMap: new Map(),
  pullMetadataMap: new Map(),
} as unknown as Parameters<typeof toSecretaryEntry>[1];

const replicated = (extra: Record<string, unknown>) =>
  ({
    id: 'e1',
    dogId: 'dog-1',
    showId: 'show-1',
    entryStatus: 'withdrawn',
    ...extra,
  }) as never;

describe('withdrawal reason code read from the replicated row (MYK9-2741)', () => {
  it('reads the code offline with no side-read metadata', () => {
    const mapped = toSecretaryEntry(replicated({ withdrawal_reason_code: 'in_season' }), relations);
    expect(mapped.withdrawal_reason_code).toBe('in_season');
  });

  it('reads the camelCase replica field too, and null when the row has none', () => {
    expect(
      toSecretaryEntry(replicated({ withdrawalReasonCode: 'judge_change' }), relations)
        .withdrawal_reason_code
    ).toBe('judge_change');
    expect(toSecretaryEntry(replicated({}), relations).withdrawal_reason_code).toBeNull();
  });

  it('reads left_before_acceptance from the row, and a masked or missing one as false (MYK9-3567)', () => {
    const read = (extra: Record<string, unknown>) =>
      toSecretaryEntry(replicated(extra), relations).left_before_acceptance;
    expect(read({ left_before_acceptance: true })).toBe(true);
    expect(read({ leftBeforeAcceptance: true })).toBe(true);
    expect(read({ left_before_acceptance: null })).toBe(false);
    expect(read({})).toBe(false);
  });

  it('ignores a side-read code and keeps the refund decision unknown when the side read failed', () => {
    const failed = toSecretaryEntry(replicated({ withdrawal_reason_code: 'in_season' }), {
      ...relations,
      pullMetadataMap: null,
    } as never);
    expect(failed.withdrawal_reason_code).toBe('in_season');
    expect(failed.refund_decision_unknown).toBe(true);
  });

  it('shows "Withdrawn · ... · refund per the premium" and is not a secretary removal', () => {
    const secretary = toSecretaryEntry(
      replicated({ withdrawal_reason_code: 'in_season' }),
      relations
    );
    const managed = mapSecretaryEntryToEntryManagementEntry(secretary as never);
    expect(removalSummaryLine(managed)).toBe('Withdrawn · Dog in season · refund per the premium');
    expect(
      classifyEntryRemoval({
        entryStatus: 'withdrawn',
        withdrawalReasonCode: secretary.withdrawal_reason_code,
      })
    ).toBe('withdrawn');
  });

  it('carries a local Withdraw into the read at once, before it syncs', () => {
    const patch = buildReplicatedEntryStatusUpdate('withdrawn', 'Injury', 'in_season');
    const before = toSecretaryEntry(replicated({ entryStatus: 'confirmed' }), relations);
    const afterWrite = toSecretaryEntry(replicated({ ...patch, syncStatus: 'pending' }), relations);
    expect(afterWrite.withdrawal_reason_code).toBe('in_season');
    expect(mergeStoredSecretaryEntries([before], [afterWrite])[0]?.withdrawal_reason_code).toBe(
      'in_season'
    );
  });

  it('exempts an offline in-season withdrawal from the AKC recording fee', () => {
    const secretary = toSecretaryEntry(
      replicated({ withdrawal_reason_code: 'in_season' }),
      relations
    );
    const fields = mapCatalogEntryFields(
      secretary as unknown as ReportDbEntry,
      { name: 'Handler', source: 'entry' },
      null
    );
    const base = {
      id: 'e1',
      armband: '1',
      runOrder: 1,
      callName: 'Rocket',
      breed: 'Beagle',
      handler: 'Handler',
      registrationNumber: null,
      checkInStatus: null,
      section: null,
      isScored: false,
      resultText: null,
      searchTimeSeconds: null,
      totalFaults: null,
      finalPlacement: null,
      entryStatus: 'withdrawn',
    } as ReportEntry;
    const result = resolveAKCTrialSecretaryReportPolicy('2026-06-12', [{ ...base, ...fields }]);
    expect(result).toMatchObject({ ok: true, totalEntries: 1, excludedRuns: 1, paidRuns: 0 });
  });
});
