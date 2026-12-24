import { getRegistrySportName, listRegistries } from '@/features/registries';
import { formatTrialTypeLabel, getTrialTypesForOrganization } from '@/types/template.types';

/** Maps show organization to a default trial type (discipline); undefined for an unknown org. */
export function defaultTrialType(organization: string): string | undefined {
  const id = organization.trim().toUpperCase();
  return (listRegistries() as string[]).includes(id) ? getRegistrySportName(id) : undefined;
}

/**
 * When the show's organization changes, a draft trial holding a sport the new one does not
 * offer (Agility picked under UKC, then AKC) takes that registry's default (MYK9-3502).
 */
export function retypeTrialsForOrganization<T extends { trialType?: string | undefined }>(
  state: { trials: T[]; show: { organization: string } },
  to: string | undefined
): T[] {
  const { trials } = state;
  if (!to || to === state.show.organization) return trials;
  const offered: string[] = getTrialTypesForOrganization(to);
  return trials.map(trial =>
    !trial.trialType || offered.includes(formatTrialTypeLabel(trial.trialType))
      ? trial
      : { ...trial, trialType: defaultTrialType(to) }
  );
}
