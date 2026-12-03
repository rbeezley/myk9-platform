// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';

const loadHandlerPeople = vi.hoisted(() => vi.fn());
vi.mock('./handlerHydration', () => ({ loadHandlerPeople }));

import { resolveReportPayer } from '@/pages/secretary/ReportsPage/reportPayer';
import type { ReportDbEntry } from '@/lib/reports/types';
import { mapReplicatedEntriesWithHandlerIdentity } from './entryHandlerReadBoundary';

const dog = { id: 'dog-1', name: 'Cooper', callName: 'Cooper', ownerId: 'person-1' };
const entry = { id: 'entry-1', dogId: 'dog-1', dogOwnerId: 'person-1' } as ReplicatedEntry;

function run() {
  const dogsMap = new Map([['dog-1', dog as unknown as ReplicatedDog]]);
  return mapReplicatedEntriesWithHandlerIdentity([entry], dogsMap, e =>
    mapReplicatedEntryToDbRow(e, { dog: dogsMap.get('dog-1') ?? null })
  );
}

// MYK9-1320: a replicated dog row carries only owner_id, so the mapper emits the owner with null
// names. Every replication-path reader (the trial Financials card, among them) showed a blank
// owner until the people join filled it in.
describe('replicated entry reads: owner names', () => {
  beforeEach(() => {
    loadHandlerPeople.mockReset();
  });

  it('fills the dog owner names from the people the read already hydrated', async () => {
    loadHandlerPeople.mockResolvedValue(
      new Map([['person-1', { id: 'person-1', first_name: 'Jordan', last_name: 'Ellis' }]])
    );

    const [row] = await run();

    // The read asks for the owner's person row, so the names come from the real hydration path.
    expect(loadHandlerPeople).toHaveBeenCalledWith(expect.arrayContaining(['person-1']));
    expect((row?.dog as { owner: unknown }).owner).toMatchObject({
      id: 'person-1',
      first_name: 'Jordan',
      last_name: 'Ellis',
    });
  });

  it('leaves the owner names null, not invented, when the person is not available yet', async () => {
    loadHandlerPeople.mockResolvedValue(new Map());

    const [row] = await run();

    expect((row?.dog as { owner: unknown }).owner).toMatchObject({
      id: 'person-1',
      first_name: null,
      last_name: null,
    });
  });
});

// MYK9-2743: the Financial Report names a formless payer from `handler_person`. The replicated
// read used to carry only `handler_identity`, so a known payer printed as "Payer name not
// available". The person is keyed by the entry's own handler id, never by handler free text.
describe('replicated entry reads: formless payer name', () => {
  beforeEach(() => {
    loadHandlerPeople.mockReset();
  });

  const formless = {
    id: 'entry-2',
    dogId: 'dog-1',
    dogOwnerId: 'person-1',
    handlerId: 'person-2',
    handler: 'Free Text Name',
  } as ReplicatedEntry;

  async function runFormless() {
    const dogsMap = new Map([['dog-1', dog as unknown as ReplicatedDog]]);
    const [row] = await mapReplicatedEntriesWithHandlerIdentity([formless], dogsMap, e =>
      mapReplicatedEntryToDbRow(e, { dog: dogsMap.get('dog-1') ?? null })
    );
    return row as unknown as ReportDbEntry;
  }

  it('names the payer from the hydrated person keyed by handler id', async () => {
    loadHandlerPeople.mockResolvedValue(
      new Map([['person-2', { id: 'person-2', first_name: 'Hal', last_name: 'Jones' }]])
    );

    expect(resolveReportPayer(await runFormless())).toEqual({
      payerId: 'person-2',
      payerName: 'Hal Jones',
    });
  });

  it('leaves the payer unnamed, never the free text, when the person is not hydrated', async () => {
    loadHandlerPeople.mockResolvedValue(new Map());

    expect(resolveReportPayer(await runFormless())).toEqual({ payerId: 'person-2' });
  });
});
