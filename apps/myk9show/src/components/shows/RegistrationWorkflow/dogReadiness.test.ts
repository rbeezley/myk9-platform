import { describe, expect, it } from 'vitest';
import type { Dog } from '@/types/dog-types';
import { dogReadinessChipText, getDogReadinessItems } from './dogReadiness';

const fullOwner = {
  id: 'p1',
  name: 'Pat Owner',
  streetAddress: '1 Main St',
  city: 'Topeka',
  state: 'KS',
  zipCode: '66601',
};

function makeDog(overrides: Record<string, unknown> = {}): Dog {
  return {
    id: 'd1',
    name: 'Maple',
    registrations: [{ organization: 'AKC', registrationNumber: 'SR12345601' }],
    registrationsReadComplete: true,
    owner: fullOwner,
    ...overrides,
  } as unknown as Dog;
}

const base = {
  trials: [
    {
      registryId: 'AKC',
      trialType: 'Scent Work',
      classes: [{ className: 'Novice', element: 'Container', level: 'Novice' }],
    },
  ],
  isOwnAddress: true,
  ownerAddressWarnOnly: false,
  managerExemption: false,
};

describe('getDogReadinessItems (MYK9-3093)', () => {
  it('reports nothing for a ready dog', () => {
    const items = getDogReadinessItems({ ...base, dog: makeDog() });
    expect(items).toEqual([]);
    expect(dogReadinessChipText(items)).toBeNull();
  });

  it('names a missing registration', () => {
    const items = getDogReadinessItems({ ...base, dog: makeDog({ registrations: [] }) });
    expect(items).toEqual([{ fix: 'registration', label: 'AKC registration', registryId: 'AKC' }]);
    expect(dogReadinessChipText(items)).toBe('1 step to enter');
  });

  it('points the registration fix at the registry that is missing, not the first trial', () => {
    const items = getDogReadinessItems({
      ...base,
      trials: [base.trials[0]!, { ...base.trials[0]!, registryId: 'UKC' }],
      dog: makeDog(),
    });
    expect(items).toEqual([{ fix: 'registration', label: 'UKC registration', registryId: 'UKC' }]);
  });

  it('names a missing owner address as the exhibitor’s own', () => {
    const items = getDogReadinessItems({
      ...base,
      dog: makeDog({ owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items).toEqual([{ fix: 'owner-address', label: 'your address' }]);
  });

  it('says "owner\'s address" when staff enter for someone else', () => {
    const items = getDogReadinessItems({
      ...base,
      isOwnAddress: false,
      dog: makeDog({ owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items[0]?.label).toBe("owner's address");
  });

  it('counts both items as two steps', () => {
    const items = getDogReadinessItems({
      ...base,
      dog: makeDog({ registrations: [], owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items.map(i => i.fix)).toEqual(['registration', 'owner-address']);
    expect(dogReadinessChipText(items)).toBe('2 steps to enter');
  });

  it('is silent when the registration read did not complete', () => {
    const items = getDogReadinessItems({
      ...base,
      dog: makeDog({ registrations: [], registrationsReadComplete: false }),
    });
    expect(items).toEqual([]);
  });

  it('skips only the registration check for a show-manager exemption', () => {
    const items = getDogReadinessItems({
      ...base,
      managerExemption: true,
      dog: makeDog({ registrations: [], owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items.map(i => i.fix)).toEqual(['owner-address']);
  });

  it('skips only the address check when the address is warn-only', () => {
    const items = getDogReadinessItems({
      ...base,
      ownerAddressWarnOnly: true,
      dog: makeDog({ registrations: [], owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items.map(i => i.fix)).toEqual(['registration']);
  });

  it('does not flag an unregistered puppy whose only classes are conformation puppy classes', () => {
    const items = getDogReadinessItems({
      ...base,
      trials: [
        {
          registryId: 'AKC',
          trialType: 'Conformation',
          classes: [{ className: '6-9 Month Puppy', element: 'Puppy', level: '6-9 Months' }],
        },
      ],
      dog: makeDog({ registrations: [] }),
    });
    expect(items).toEqual([]);
  });

  it('flags nothing before any classes are loaded, registration or address', () => {
    const items = getDogReadinessItems({
      ...base,
      trials: [{ registryId: 'AKC' }],
      dog: makeDog({ registrations: [], owner: { id: 'p1', name: 'Pat' } }),
    });
    expect(items).toEqual([]);
  });

  it('asks no address of a UKC-only show', () => {
    const items = getDogReadinessItems({
      ...base,
      trials: [{ registryId: 'UKC', classes: [{ className: 'Novice' }] }],
      dog: makeDog({
        registrations: [{ organization: 'UKC', registrationNumber: 'U1' }],
        owner: { id: 'p1', name: 'Pat' },
      }),
    });
    expect(items).toEqual([]);
  });

  it('reports nothing for an unknown dog', () => {
    expect(getDogReadinessItems({ ...base, dog: undefined })).toEqual([]);
  });
});
