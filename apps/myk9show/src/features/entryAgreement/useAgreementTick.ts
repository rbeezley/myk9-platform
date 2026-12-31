import { useCallback, useState } from 'react';
import { generateUUID } from '@/utils/idUtils';
import type { AgreementAcceptance } from './entryAgreementRecord';

/**
 * MYK9-3832: a tick belongs to the show and the wording it was given for. If either changes, the box
 * is empty again, so nothing is recorded that was not read.
 */
export function useAgreementTick(showId: string | undefined, wording: string | undefined) {
  const [tick, setTick] = useState<(AgreementAcceptance & { showId: string }) | null>(null);
  const acceptance =
    tick && tick.showId === showId && tick.agreementText === wording ? tick : undefined;
  const setAgreed = useCallback(
    (agreed: boolean) =>
      setTick(
        agreed && showId && wording
          ? {
              showId,
              agreementText: wording,
              acceptanceId: generateUUID(),
              acceptedAt: new Date().toISOString(),
            }
          : null
      ),
    [showId, wording]
  );
  return { agreed: !!acceptance, acceptance, setAgreed };
}
