/**
 * MYK9-1885: a show's Nationals flag (not a second trial-type choice) decides
 * that its AKC Scent Work trials score on the Nationals sheet. Trials already
 * typed "Scent Work Nationals" resolve to it directly; other registries and
 * sports are untouched.
 */
import { deriveRegistryId } from '@/features/registries';
import { showIsFlaggedNationals } from '@/features/registries/akcNationals';

const AKC_SCENT_WORK = 'akc-scent-work';
const AKC_SCENT_WORK_NATIONALS = 'akc-scent-work-nationals';

export function applyShowNationals(
  sportTypeCode: string | null,
  show: { organization?: string | null | undefined; isNationals?: boolean | null | undefined }
): string | null {
  if (sportTypeCode !== AKC_SCENT_WORK || !showIsFlaggedNationals(show)) return sportTypeCode;
  return deriveRegistryId(show.organization) === 'AKC' ? AKC_SCENT_WORK_NATIONALS : sportTypeCode;
}

/**
 * The scoresheet for a trial or class that resolved to Nationals, by the show's stored flag or by
 * its own type or name ("Scent Work Nationals"). The hide switch (MYK9-2488) does not change it:
 * the database ranks that show by points, so it must be scored on the sheet that records them.
 */
export function nationalsScoresheetKey(): 'AKC_SCENT_WORK_NATIONAL' {
  return 'AKC_SCENT_WORK_NATIONAL';
}
