/**
 * MYK9-3496: how a club takes an entry besides online, read from what the show already has
 * (owner, 2026-12-24): by mail when it takes checks and the secretary has a mailing address,
 * by email when the secretary has an email.
 */
import { createContext, useContext, type ReactNode } from 'react';
import type { ShowOfficial } from '@/hooks/queries/useShowOfficials';

export interface PaperEntryMethods {
  mail: boolean;
  email: boolean;
}

export function paperEntryMethods(
  show: { acceptCheckPayments?: boolean | undefined },
  secretary: Pick<ShowOfficial, 'email' | 'mailingAddress'> | undefined
): PaperEntryMethods {
  return {
    mail: show.acceptCheckPayments === true && !!secretary?.mailingAddress?.trim(),
    email: !!secretary?.email?.trim(),
  };
}

export interface PublicSubmission extends PaperEntryMethods {
  /** The entry blank downloads, empty when no paper entry can be sent now. */
  blanks: ReactNode[];
}

/** The default claims no paper method: nothing is offered until the page owner has said so. */
export const PublicSubmissionContext = createContext<PublicSubmission>({
  mail: false,
  email: false,
  blanks: [],
});

export function usePublicSubmission(): PublicSubmission {
  return useContext(PublicSubmissionContext);
}
