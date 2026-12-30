import { isMeaningfulBreed } from '@/types/dog-types';
import type { ReportDbEntry } from '@/lib/reports/types';

/**
 * The breed a report prints (MYK9-3811): the trial registry's registration, else the breed typed
 * on the dog. Another registry's breed is never borrowed. `registryBreed` is null when there is
 * no trial or its registry's registration records none.
 */
export function resolveReportBreed(
  dog: ReportDbEntry['dog'],
  registryBreed: string | null
): string {
  const typed = dog?.breed as string | null | undefined;
  return [registryBreed, typed].find(isMeaningfulBreed)?.trim() ?? '';
}
