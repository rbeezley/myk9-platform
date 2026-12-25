import { describe, expect, it } from 'vitest';

import { buildConfirmationEmailData, ENTRY_DOG_EMBED } from './entryConfirmations';
import { entry, show } from './entryConfirmationRunHarness';

// MYK9-3554: the accepted email printed the call name for a dog whose `dogs.name` is blank,
// while the entry blank printed the registered name from the dog's registration.

const registration = (organization: string, registeredName: string | null) => ({
  id: `${organization}-1`,
  organization,
  registered_name: registeredName,
  is_primary: false,
  created_at: '2026-01-01T00:00:00Z',
});

const dog = (name: string | null, registrations: ReturnType<typeof registration>[]) => ({
  name,
  call_name: 'Vesper',
  breed: 'GSP',
  sex: 'F',
  registrations,
});

function dataFor(entries: ReturnType<typeof entry>[], registryId = 'AKC') {
  const base = show();
  return buildConfirmationEmailData({
    show: { ...base, trials: base.trials.map(t => ({ ...t, registry_id: registryId })) },
    entries,
    recipient: null,
    judgeByClass: new Map(),
    confirmationNumber: 'R-1',
    siteUrl: null,
  });
}

describe('the dog name in an accepted-entry email', () => {
  it('prints the registered name when dogs.name is blank', () => {
    const data = dataFor([
      entry({ dog: dog('', [registration('AKC (American Kennel Club)', 'Vesper of Ridgeway')]) }),
    ]);

    expect(data.dogName).toBe('Vesper of Ridgeway');
    expect(data.dogCallName).toBe('Vesper');
  });

  it.each([
    ['AKC', 'AKC Vesper'],
    ['UKC', 'UKC Vesper'],
  ])("prints the %s name at a %s show for a dog with two registries", (registryId, expected) => {
    const registrations = [
      registration('AKC', 'AKC Vesper'),
      registration('UKC (United Kennel Club)', 'UKC Vesper'),
    ];
    const data = dataFor([entry({ dog: dog('Record Name', registrations) })], registryId);

    expect(data.dogName).toBe(expected);
  });

  it("does not borrow another registry's name", () => {
    const data = dataFor([
      entry({ dog: dog('Record Name', [registration('UKC', 'UKC Vesper')]) }),
    ]);

    expect(data.dogName).toBe('Record Name');
  });

  it.each([
    ['Record Name', 'Record Name'],
    ['  ', 'Vesper'],
  ])('with no registration and dogs.name %j prints %s', (name, expected) => {
    expect(dataFor([entry({ dog: dog(name, []) })]).dogName).toBe(expected);
  });

  it('still lists call names when the email covers several dogs', () => {
    const data = dataFor([
      entry({ dog_id: 'dog-a', dog: dog('', [registration('AKC', 'Registered A')]) }),
      entry({ dog_id: 'dog-b', dog: { ...dog('', []), call_name: 'Juniper' } }),
    ]);

    expect(data.dogName).toBe('Vesper and Juniper');
  });

  it('reads the registrations with the dog', () => {
    expect(ENTRY_DOG_EMBED).toContain(
      'registrations:dog_registrations(id, organization, registered_name, is_primary, created_at)'
    );
  });
});
