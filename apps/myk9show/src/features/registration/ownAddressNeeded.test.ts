import { describe, expect, it } from 'vitest';
import type { ExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { isOwnAddressNeeded } from './ownAddressNeeded';

const profile = (parts: Record<string, string | null>) =>
  ({
    person_id: 'me',
    person: {
      street_address: '12 Elm St',
      city: 'Springfield',
      state: 'IL',
      zip_code: '62701',
      ...parts,
    },
  }) as unknown as ExhibitorProfile;

const base = {
  workflowMode: 'exhibitor',
  registryId: 'AKC',
  profile: profile({ street_address: null }),
  dogs: [{ id: 'dog-1', ownerId: 'me' }],
  selectedDogs: ['dog-1'],
};

describe('isOwnAddressNeeded', () => {
  it('asks an exhibitor entering their own dog in an AKC show with a part missing', () => {
    expect(isOwnAddressNeeded(base)).toBe(true);
    expect(isOwnAddressNeeded({ ...base, profile: profile({ zip_code: '  ' }) })).toBe(true);
  });

  it.each([
    ['a complete address', { profile: profile({}) }],
    ['a UKC show', { registryId: 'UKC' }],
    ['an unknown registry', { registryId: null }],
    ['staff entry', { workflowMode: 'secretary_new' }],
    ['a profile that was not read', { profile: null }],
    ['no dog picked', { selectedDogs: [] }],
    ["someone else's dog", { dogs: [{ id: 'dog-1', ownerId: 'them' }] }],
  ])('does not ask for %s', (_label, change) => {
    expect(isOwnAddressNeeded({ ...base, ...change })).toBe(false);
  });
});
