import { useLayoutEffect } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isShowDraftCleanupPending } from '@/store/showDraftCleanup';
import { useWizardDraftRead } from '@/store/wizardDraftRead';
import { useWizardStore } from '@/store/wizardStore';
import { claimWizardDraft } from '@/store/wizardStore.owner';

/**
 * False until the wizard holds only what the signed-in account may see (MYK9-3511). Nothing of
 * the wizard may render before then, and an unresolved account is not an owner.
 */
export function useOwnedWizardDraft(): boolean {
  const userId = useAuthContext().user?.id;
  const draftRead = useWizardDraftRead();
  const ownerId = useWizardStore(state => state.ownerId);
  const owned = useWizardStore(
    state => !!userId && state.ownerId === userId && !isShowDraftCleanupPending(userId)
  );
  useLayoutEffect(() => {
    if (userId && draftRead) claimWizardDraft(userId);
  }, [userId, draftRead, ownerId]);
  return draftRead && owned;
}
