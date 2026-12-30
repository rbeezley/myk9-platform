import { resolveDogIdentity, toDogRegistrationLike } from '@/features/dogs/identity';
import type { ReportDbEntry } from '@/lib/reports/types';

/**
 * The breed a report prints (MYK9-3811): the trial registry's registration, else the breed typed
 * on the dog, else the breed on another registration. `registryBreed` is null when there is no
 * trial or its registry's registration records none.
 */
export function resolveReportBreed(
  dog: ReportDbEntry['dog'],
  registryBreed: string | null
): string {
  if (registryBreed) return registryBreed;
  const typed = (dog?.breed as string | null | undefined)?.trim();
  if (typed) return typed;
  const withBreed = (dog?.registrations ?? [])
    .map(toDogRegistrationLike)
    .filter(registration => registration.breed?.trim());
  return resolveDogIdentity(withBreed).breed ?? '';
}
