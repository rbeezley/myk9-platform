/**
 * MYK9-2948. The handler, catalog and registration reads are independent, so
 * hydrateReportEntries must start all three before the first resolves, and the
 * merged output must not depend on the order they resolve in.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReportDbEntry } from '@/lib/reports/types';

const mocks = vi.hoisted(() => ({
  junior: vi.fn(),
  catalog: vi.fn(),
  registrations: vi.fn(),
}));
vi.mock('@/services/database/users/juniorHandlerProfiles', () => ({
  loadEntryHandlerJuniorFlags: mocks.junior,
}));
vi.mock('@/services/database/dogs/catalogProfiles', () => ({
  loadCatalogDogProfiles: mocks.catalog,
}));
vi.mock('@/services/database/dogs/reads', () => ({ loadDogRegistrations: mocks.registrations }));

import { hydrateReportEntries } from '../reportEntryHydration';

type Hydrated = {
  handler_person?: unknown;
  dog: {
    call_name: string;
    date_of_birth?: string;
    owner: { city: string };
    registrations: unknown[];
  };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

const entries = [
  { id: 'e1', dog_id: 'd1', handler_id: 'h1', dog: { id: 'd1', call_name: 'Rex' } },
  { id: 'e2', dog_id: 'd2', handler_id: null, dog: { id: 'd2', call_name: 'Pip' } },
] as unknown as ReportDbEntry[];

const juniorRead = {
  byEntryId: new Map([['e1', { firstName: 'Kit', lastName: 'Lee', isJunior: true }]]),
  readComplete: true,
};
const catalogRead = {
  byDogId: new Map([
    [
      'd1',
      {
        dateOfBirth: '2020-01-02',
        owner: {
          firstName: 'Jo',
          lastName: 'Ng',
          streetAddress: '1 Main',
          city: 'Austin',
          state: 'TX',
          zipCode: '78701',
        },
      },
    ],
  ]),
  readComplete: true,
};
const registrationsRead = {
  byDog: new Map([['d1', [{ registration_number: 'R1' }]]]),
  registrationsReadComplete: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('hydrateReportEntries parallelism', () => {
  it('starts all three reads before any resolves and merges every field whatever the resolve order', async () => {
    const j = deferred<typeof juniorRead>();
    const c = deferred<typeof catalogRead>();
    const r = deferred<typeof registrationsRead>();
    mocks.junior.mockReturnValue(j.promise);
    mocks.catalog.mockReturnValue(c.promise);
    mocks.registrations.mockReturnValue(r.promise);

    const result = hydrateReportEntries(entries);
    await Promise.resolve();
    await Promise.resolve();
    expect(mocks.junior).toHaveBeenCalledTimes(1);
    expect(mocks.catalog).toHaveBeenCalledTimes(1);
    expect(mocks.registrations).toHaveBeenCalledTimes(1);

    r.resolve(registrationsRead);
    j.resolve(juniorRead);
    c.resolve(catalogRead);
    const out = await result;

    expect(out.entries.map(e => e.id)).toEqual(['e1', 'e2']);
    const first = out.entries[0] as unknown as Hydrated;
    expect(first.handler_person).toEqual({ first_name: 'Kit', last_name: 'Lee', is_junior: true });
    expect(first.dog.date_of_birth).toBe('2020-01-02');
    expect(first.dog.owner.city).toBe('Austin');
    expect(first.dog.registrations).toEqual([{ registration_number: 'R1' }]);
    expect(first.dog.call_name).toBe('Rex');
    const second = out.entries[1] as unknown as Hydrated;
    expect(second.handler_person).toBeUndefined();
    expect(second.dog.registrations).toEqual([]);
    expect(out.catalogProfilesReadComplete).toBe(true);
    expect(out.registrationsReadComplete).toBe(true);
  });

  it('gives the same output for every resolve order', async () => {
    const outputs: string[] = [];
    for (const order of [
      ['j', 'c', 'r'],
      ['r', 'c', 'j'],
      ['c', 'r', 'j'],
    ] as const) {
      const d = {
        j: deferred<typeof juniorRead>(),
        c: deferred<typeof catalogRead>(),
        r: deferred<typeof registrationsRead>(),
      };
      mocks.junior.mockReturnValue(d.j.promise);
      mocks.catalog.mockReturnValue(d.c.promise);
      mocks.registrations.mockReturnValue(d.r.promise);
      const p = hydrateReportEntries(entries);
      for (const key of order) {
        if (key === 'j') d.j.resolve(juniorRead);
        else if (key === 'c') d.c.resolve(catalogRead);
        else d.r.resolve(registrationsRead);
      }
      outputs.push(JSON.stringify(await p));
    }
    expect(new Set(outputs).size).toBe(1);
  });

  it('keeps the incomplete flags and drops junior marks on a partial junior read', async () => {
    mocks.junior.mockResolvedValue({ ...juniorRead, readComplete: false });
    mocks.catalog.mockResolvedValue({ byDogId: new Map(), readComplete: false });
    mocks.registrations.mockResolvedValue({ byDog: new Map(), registrationsReadComplete: false });

    const out = await hydrateReportEntries(entries);
    expect((out.entries[0] as unknown as Record<string, unknown>).handler_person).toBeUndefined();
    expect(out.catalogProfilesReadComplete).toBe(false);
    expect(out.registrationsReadComplete).toBe(false);
  });

  it('skips lookups with no ids and reports them complete', async () => {
    const bare = [{ id: 'e9', dog_id: null, handler_id: null }] as unknown as ReportDbEntry[];
    const out = await hydrateReportEntries(bare);
    expect(mocks.junior).not.toHaveBeenCalled();
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.registrations).not.toHaveBeenCalled();
    expect(out).toEqual({
      entries: bare,
      registrationsReadComplete: true,
      catalogProfilesReadComplete: true,
    });
  });
});
