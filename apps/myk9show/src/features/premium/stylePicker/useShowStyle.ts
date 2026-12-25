import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { getShowStyle } from '@/features/registries';
import type { PremiumStyle } from '@/types/premium-types';
import { useSavedStyle } from './savedStyle';

/** A saved show's style as it stands now, including one just saved. */
export function useShowStyle(showId: string | undefined): PremiumStyle | undefined {
  const saved = useSavedStyle(showId ?? '');
  const { show } = useFastShowDetails(showId ?? '');
  return saved ?? (show ? getShowStyle(show) : undefined);
}
