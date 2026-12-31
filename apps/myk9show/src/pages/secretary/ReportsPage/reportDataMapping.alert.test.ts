/** MYK9-3849: the dog's alert reaches the report rows from the device's saved copy. */
import { describe, expect, it } from 'vitest';

import { applyDogRegistrations } from '@/hooks/queries/attachDogRegistrations';
import type { ReportDbEntry } from '@/lib/reports/types';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

import { mapReportEntries } from './reportDataMapping';

const reportAlert = (entryAlert: string | undefined, dog: Partial<ReplicatedDog> | null) => {
  const row = mapReplicatedEntryToDbRow(
    { id: 'e1', dogId: 'd1', dogAlertBehavior: entryAlert } as ReplicatedEntry,
    { dog: dog && ({ id: 'd1', callName: 'Star', ...dog } as ReplicatedDog) }
  );
  // As Reports reads them: hydration builds a `dog` around the id even when there is no dog row.
  const hydrated = applyDogRegistrations([row as unknown as ReportDbEntry], {
    byDog: new Map(),
    registrationsReadComplete: true,
    serverError: null,
    source: 'server',
  });
  return mapReportEntries(hydrated.entries)[0]?.alertBehavior;
};

describe("report rows: the dog's alert", () => {
  it("takes the dog's alert", () => {
    expect(reportAlert(undefined, { alertBehavior: 'Paws' })).toBe('Paws');
  });

  it("uses the entry's copy when this device has no dog row", () => {
    expect(reportAlert('Sits', null)).toBe('Sits');
  });

  it('does not bring back an alert the dog no longer has', () => {
    expect(reportAlert('Sits', {})).toBeUndefined();
  });
});
