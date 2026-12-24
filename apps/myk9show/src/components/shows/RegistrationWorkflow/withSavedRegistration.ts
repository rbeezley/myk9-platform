import type { RegistrationFormData } from '@/components/dogs/registrationForm';
import type { Dog } from '@/types/dog-types';

/**
 * The flow's copy of a dog with one corrected registration (MYK9-3536). The flow hands
 * this dog to the entry form, so the old name must not travel on. A dog made moments ago
 * can carry rows with no id yet; those match on the organization, one per dog.
 */
export function withSavedRegistration(
  dog: Dog,
  saved: RegistrationFormData,
  previousOrganization: string
): Dog {
  const registrations = dog.registrations ?? [];
  const byId = registrations.findIndex(reg => reg.id === saved.id);
  const index =
    byId >= 0 ? byId : registrations.findIndex(reg => reg.organization === previousOrganization);
  const corrected = {
    id: saved.id,
    organization: saved.organization,
    registeredName: saved.registeredName,
    breed: saved.breed,
    variety: saved.variety ?? '',
    registrationNumber: saved.registrationNumber,
    status: saved.status,
  };
  return {
    ...dog,
    registrations:
      index >= 0
        ? registrations.map((reg, i) => (i === index ? { ...reg, ...corrected } : reg))
        : [...registrations, corrected],
  };
}
