import { useWizardStore } from '@/store/wizardStore';
import type { PremiumStep } from './types';

/** What the premium filled that she has not yet confirmed (MYK9-3040). */
export function usePremiumPending(): PremiumStep[] {
  const record = useWizardStore(state => state.premiumImport);
  return record?.needs?.filter(step => !record.confirmed.includes(step)) ?? [];
}
