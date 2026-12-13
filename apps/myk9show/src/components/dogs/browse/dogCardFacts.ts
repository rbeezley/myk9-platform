import { BREED_NOT_SET, formatDogAge, getDogBreedLabel } from '@/types/dog-types';

/**
 * Which facts a dog card spends its two lines of text on.
 *
 * MYK9-219: every card in the exhibitor's My Dogs grid rendered the owner
 * line — the viewer's own name, on the viewer's own dogs — while showing no
 * breed and no age. `useRoleBasedDogs` scopes an exhibitor-only roster to dogs
 * that person owns, so the owner line on that surface is not merely redundant,
 * it is redundant by construction and can never carry new information.
 *
 * Secretaries and admins see every dog on the platform, where owner is the
 * fact they are most often scanning for, so it stays.
 */
export type DogCardFactKind = 'breed' | 'age' | 'owner';

export interface DogCardFact {
  kind: DogCardFactKind;
  text: string;
}

export interface DogCardFactOptions {
  /**
   * False on the exhibitor-only roster, where every dog belongs to the viewer.
   */
  showOwner: boolean;
  /** Reference instant for the age calculation; injectable for tests. */
  now?: Date;
}

/**
 * Structural, and derived from the two formatters rather than from `Dog`, so a
 * caller holding a mapped row or a partial does not need a cast and the shape
 * cannot drift from what the formatters actually read.
 */
export type DogCardFactSource = Parameters<typeof getDogBreedLabel>[0] &
  Parameters<typeof formatDogAge>[0] & {
    ownerName?: string | null | undefined;
    ownerUnavailableOffline?: boolean | undefined;
  };

/** Shown in place of an owner the device could not read offline and never saw online (MYK9-1189). */
export const OWNER_UNAVAILABLE_OFFLINE_LABEL = 'Owner unavailable offline';

export function getDogCardFacts(
  dog: DogCardFactSource,
  { showOwner, now }: DogCardFactOptions
): DogCardFact[] {
  const facts: DogCardFact[] = [];

  // Always the shared formatter, never `dog.breed` — the exhibitor-ux-remediation
  // change (tasks 2.1/2.2) requires one stored value to render one way across
  // the My Dogs list, the dog record and the wizard, and requires that a dog
  // with no registration is never given a substitute breed. `getDogBreedLabel`
  // is that formatter; its empty state reads as an absence, not a breed.
  facts.push({ kind: 'breed', text: getDogBreedLabel(dog) });

  const age = now ? formatDogAge(dog, now) : formatDogAge(dog);
  if (age) facts.push({ kind: 'age', text: age });

  if (showOwner && dog.ownerName) facts.push({ kind: 'owner', text: dog.ownerName });
  else if (showOwner && dog.ownerUnavailableOffline)
    facts.push({ kind: 'owner', text: OWNER_UNAVAILABLE_OFFLINE_LABEL });

  return facts;
}

export interface DogIdentityLineOptions extends DogCardFactOptions {
  /** Replaces the breed text (the card says "Breed varies by registry"). */
  breedText?: string | undefined;
  /** The compact list leaves the age off. */
  includeAge?: boolean;
}

/**
 * The one muted line under a dog's name: breed, sex, age, owner, as plain text. Sex is a fact, not
 * a status, so it gets no colored badge. A dog with no breed on record shows no breed at all, never
 * the "Breed not set" label: from a list there is nothing to do about it, and the dog's own page
 * carries the prompt.
 */
export function getDogIdentityLine(
  dog: DogCardFactSource & { sex?: string | null | undefined },
  { breedText, includeAge = true, ...options }: DogIdentityLineOptions
): string {
  const parts: string[] = [];
  for (const fact of getDogCardFacts(dog, options)) {
    if (fact.kind === 'age' && !includeAge) continue;
    if (fact.kind === 'breed') {
      const text = breedText ?? fact.text;
      if (text !== BREED_NOT_SET) parts.push(text);
      if (dog.sex) parts.push(dog.sex.charAt(0).toUpperCase() + dog.sex.slice(1));
      continue;
    }
    parts.push(fact.text);
  }
  return parts.join(' · ');
}
