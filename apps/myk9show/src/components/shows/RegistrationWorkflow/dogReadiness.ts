import type { Dog } from '@/types/dog-types';
import { resolveConfiguredRegistryId } from '@/features/registries';
import { getRegistrationPrerequisite } from './registrationPrerequisite';
import { getOwnerAddressPrerequisite } from './ownerAddressPrerequisite';
import type { RegistrationFix } from './ownerAddressPrerequisite';

/** One thing a dog still needs before its classes can be picked (MYK9-3093). */
export interface DogReadinessItem {
  fix: RegistrationFix;
  /** Short name for the chip's tooltip, e.g. "AKC registration". */
  label: string;
}

interface DogReadinessInput {
  dog: Dog | undefined;
  trials: ReadonlyArray<{ registryId?: string | null | undefined }>;
  isOwnAddress: boolean;
  ownerAddressWarnOnly: boolean;
  /** This show's own staff are exempt from the registration number (MYK9-1162). */
  managerExemption: boolean;
}

/**
 * What stands between a dog and its class picker. This only SURFACES the checks
 * the class cards already run (`getRegistrationPrerequisite`,
 * `getOwnerAddressPrerequisite`); it adds no rule. The registration check uses
 * no class, so the conformation-puppy carve-out (which is per class) never
 * applies here: a dog is flagged only when it would be blocked for a normal class.
 */
export function getDogReadinessItems({
  dog,
  trials,
  isOwnAddress,
  ownerAddressWarnOnly,
  managerExemption,
}: DogReadinessInput): DogReadinessItem[] {
  if (!dog) return [];
  const items: DogReadinessItem[] = [];

  const registryLabels: string[] = [];
  for (const trial of trials) {
    // Same resolution the class cards use, so the chip never disagrees with them.
    const registry = resolveConfiguredRegistryId(trial.registryId);
    const result = getRegistrationPrerequisite({
      registrations: dog.registrations,
      registryId: registry,
      trialType: null,
      className: null,
      element: null,
      level: null,
      managerExemption,
    });
    const name = registry ?? 'sanctioning organization';
    if (!result.allowed && !registryLabels.includes(name)) registryLabels.push(name);
  }
  // Reads empty for a failed read as well as for a dog with none; the class
  // cards say nothing then, so neither do we.
  if (registryLabels.length > 0 && dog.registrationsReadComplete !== false) {
    items.push({ fix: 'registration', label: `${registryLabels.join(' / ')} registration` });
  }

  const addressBlocked = trials.some(
    trial =>
      !getOwnerAddressPrerequisite({
        owner: dog.owner,
        registryId: trial.registryId,
        isOwnAddress,
        warnOnly: ownerAddressWarnOnly,
      }).allowed
  );
  if (addressBlocked) {
    items.push({ fix: 'owner-address', label: isOwnAddress ? 'your address' : "owner's address" });
  }
  return items;
}

/** "1 step to enter" / "2 steps to enter"; null when nothing is missing. */
export function dogReadinessChipText(items: readonly DogReadinessItem[]): string | null {
  if (items.length === 0) return null;
  return `${items.length} step${items.length === 1 ? '' : 's'} to enter`;
}
