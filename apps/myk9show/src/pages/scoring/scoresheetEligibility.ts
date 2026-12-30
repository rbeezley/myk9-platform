import { isOnClassRunList } from '@/features/_shared/entryAccounting';
import { isHeldEntry } from '@/features/dogs/identity';

/**
 * Whether the entry belongs on a paper scoresheet. One rule for the list and for every write
 * (MYK9-3833): a dog can leave while its form is open.
 */
export function isOnPaperScoresheet(entry: Parameters<typeof isHeldEntry>[0]): boolean {
  return isOnClassRunList(entry) && !isHeldEntry(entry);
}
