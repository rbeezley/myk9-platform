import { useCallback, useState } from 'react';
import { generateUUID } from '@/utils/idUtils';
import type { AgreementAcceptance } from './entryAgreementRecord';

type Signers = AgreementAcceptance['signers'];

const signersKey = (signers: Signers) => JSON.stringify(Object.entries(signers ?? {}).sort());

/**
 * MYK9-3832: a tick is a snapshot of what was confirmed: the show, the wording and, for staff, whose
 * signed forms they hold. If any of that changes the box is empty again, so nothing is recorded that
 * was not confirmed.
 */
export function useAgreementTick(
  showId: string | undefined,
  wording: string | undefined,
  signers?: Signers
) {
  const [tick, setTick] = useState<(AgreementAcceptance & { showId: string }) | null>(null);
  const acceptance =
    tick &&
    tick.showId === showId &&
    tick.agreementText === wording &&
    signersKey(tick.signers) === signersKey(signers)
      ? tick
      : undefined;
  const setAgreed = useCallback(
    (agreed: boolean) =>
      setTick(
        agreed && showId && wording
          ? {
              showId,
              agreementText: wording,
              signers,
              acceptanceId: generateUUID(),
              acceptedAt: new Date().toISOString(),
            }
          : null
      ),
    [showId, wording, signers]
  );
  return { agreed: !!acceptance, acceptance, setAgreed };
}
