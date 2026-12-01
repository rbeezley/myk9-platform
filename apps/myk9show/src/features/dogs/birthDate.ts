/** A dog's birth date is optional (MYK9-2648); a blank one is a checklist warning, never a block. */
export function hasBirthDate(dog: {
  dateOfBirth?: string | null | undefined;
  birthDate?: string | null | undefined;
}): boolean {
  return Boolean((dog.dateOfBirth || dog.birthDate)?.trim());
}

/** The ids of the roster dogs that have no date of birth on record. */
export function dogsWithoutBirthDate(
  dogs: readonly {
    id: string;
    dateOfBirth?: string | null | undefined;
    birthDate?: string | null | undefined;
  }[]
): Set<string> {
  return new Set(dogs.filter(dog => !hasBirthDate(dog)).map(dog => dog.id));
}
