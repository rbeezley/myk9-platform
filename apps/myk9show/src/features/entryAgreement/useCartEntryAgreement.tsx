import type { ReactNode } from 'react';
import { EntryAgreementSection } from '@/components/shows/RegistrationWorkflow/PaymentStep/EntryAgreementSection';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import { AGREEMENT_MISSING_REASON } from '@/pages/RegistrationWizardPage/proceedGating';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { recordEntryAgreement } from './entryAgreementRecord';
import { useAgreementTick } from './useAgreementTick';

export const CART_AGREEMENT_UNTICKED_MESSAGE =
  'Please review and agree to the entry agreement before paying.';

/**
 * MYK9-3832: /cart can take payment for classes picked in the wizard but never submitted there,
 * so it asks for the registry's entry agreement too and records it before checkout. Lines that
 * already carry an entry were accepted when that entry was made, so they ask nothing.
 */
export function useCartEntryAgreement(
  showId: string | undefined,
  organization: string | null | undefined,
  items: readonly { dog_id?: string | null; entry_id?: string | null }[]
): {
  section: ReactNode;
  /** Records her acceptance; resolves to why checkout must stop, or null to go on. */
  record: () => Promise<string | null>;
} {
  const dogIds = [
    ...new Set(items.flatMap(item => (!item.entry_id && item.dog_id ? [item.dog_id] : []))),
  ];
  const asks = !!organization && dogIds.length > 0;
  const { data, isSuccess, isPlaceholderData } = useOrganizationAgreement(asks ? organization : '');
  const { agreed, acceptance, setAgreed } = useAgreementTick(showId, data?.agreement_text, dogIds);

  const record = async (): Promise<string | null> => {
    if (!asks || !showId) return null;
    if (!isSuccess || isPlaceholderData) {
      return 'The entry agreement has not loaded yet, so nothing was charged. Try again in a moment.';
    }
    if (!data) return AGREEMENT_MISSING_REASON;
    if (!acceptance) return CART_AGREEMENT_UNTICKED_MESSAGE;
    try {
      await recordEntryAgreement({
        acceptanceId: acceptance.acceptanceId,
        agreementText: acceptance.agreementText,
        acceptedAt: acceptance.acceptedAt,
        showId,
        dogIds,
        method: 'online',
      });
    } catch (error) {
      if (error instanceof PlainEntryError) return error.message;
      throw error;
    }
    return null;
  };

  return {
    section: asks ? (
      <EntryAgreementSection organization={organization} agreed={agreed} onAgree={setAgreed} />
    ) : null,
    record,
  };
}
