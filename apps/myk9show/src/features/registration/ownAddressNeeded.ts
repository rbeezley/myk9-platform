import type { ExhibitorProfile } from '@/hooks/useExhibitorProfile';
import type { Dog } from '@/types/dog-types';
import {
  OWNER_ADDRESS_PARTS,
  ownerAddressMissingParts,
  type AddressPartsLike,
} from './ownerAddress';

type Person = NonNullable<ExhibitorProfile['person']>;

function personAddressParts(person: Person): Required<AddressPartsLike> {
  return {
    streetAddress: person.street_address,
    city: person.city,
    state: person.state,
    zipCode: person.zip_code,
  };
}

/**
 * Whether the dog is the signed-in person's own. An unread id counts as own, so
 * nothing changes until both are known.
 */
export function isOwnDog(
  ownerId: string | null | undefined,
  personId: string | null | undefined
): boolean {
  return !ownerId || !personId || ownerId === personId;
}

/** The address parts the exhibitor's own record still lacks, as form keys. */
export function missingAddressKeys(person: Person) {
  const parts = personAddressParts(person);
  return OWNER_ADDRESS_PARTS.filter(([key]) => !parts[key]?.trim()).map(([key]) => key);
}

/**
 * MYK9-3676: should the Dogs step ask the exhibitor for their address? Only for
 * an AKC show, with their own dog picked, and a record we have read that is
 * incomplete. Anything unknown asks nothing; the class step still blocks.
 */
export function isOwnAddressNeeded({
  workflowMode,
  registryId,
  profile,
  dogs,
  selectedDogs,
}: {
  workflowMode: string;
  registryId: string | null | undefined;
  profile: ExhibitorProfile | null | undefined;
  dogs: ReadonlyArray<Pick<Dog, 'id' | 'ownerId'>>;
  selectedDogs: readonly string[];
}): boolean {
  if (workflowMode !== 'exhibitor' || registryId !== 'AKC' || !profile?.person) return false;
  if (ownerAddressMissingParts(personAddressParts(profile.person)).length === 0) return false;
  return dogs.some(dog => dog.ownerId === profile.person_id && selectedDogs.includes(dog.id));
}
