import { describe, expect, it, vi } from 'vitest';
import type { Dog } from '@/types/dog-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { buildRegistrationNumberDoor } from '../registrationNumberDoor';

const entry = { id: 'e1', showId: 'show-1' } as EntryManagementEntry;
const dog = { id: 'd1' } as Dog;

describe('buildRegistrationNumberDoor', () => {
  it('opens the panel for the row’s dog and registry', () => {
    const requestNumber = vi.fn();
    const door = buildRegistrationNumberDoor({
      rows: [{ entry, registryId: 'UKC', dog }],
      ready: true,
      requestNumber,
    })(entry);
    expect(door.kind).toBe('add');
    if (door.kind === 'add') door.open();
    expect(requestNumber).toHaveBeenCalledWith(dog, 'UKC');
  });

  it('links to the list while the rows are still loading or the dog is missing', () => {
    const href = '/shows/show-1/entries?tab=exceptions&exception=registration-needed';
    expect(
      buildRegistrationNumberDoor({ rows: [], ready: false, requestNumber: vi.fn() })(entry)
    ).toEqual({ kind: 'link', href });
    expect(
      buildRegistrationNumberDoor({
        rows: [{ entry, registryId: 'AKC', dog: undefined }],
        ready: true,
        requestNumber: vi.fn(),
      })(entry)
    ).toEqual({ kind: 'link', href });
  });

  it('says unavailable when everything loaded but the entry has no row (its trial is missing)', () => {
    expect(
      buildRegistrationNumberDoor({ rows: [], ready: true, requestNumber: vi.fn() })(entry)
    ).toEqual({ kind: 'unavailable' });
  });
});
