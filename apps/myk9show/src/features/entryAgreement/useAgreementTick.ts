import { useCallback, useState } from 'react';
import { generateUUID } from '@/utils/idUtils';
import type { AgreementAcceptance } from './entryAgreementRecord';

type Tick = AgreementAcceptance & { showId: string; dogIds: readonly string[] };

/**
 * MYK9-3832: a tick covers the show, the wording and the dogs on screen when it was made. If the show
 * or wording changes, or a dog is added, the box is empty again, so nothing is recorded that was not
 * confirmed. Removing a dog keeps it.
 */
export function useAgreementTick(
  showId: string | undefined,
  wording: string | undefined,
  dogIds: readonly string[]
) {
  const [tick, setTick] = useState<Tick | null>(null);
  const acceptance =
    tick &&
    tick.showId === showId &&
    tick.agreementText === wording &&
    dogIds.every(id => tick.dogIds.includes(id))
      ? tick
      : undefined;
  const setAgreed = useCallback(
    (agreed: boolean) =>
      setTick(
        agreed && showId && wording
          ? {
              showId,
              dogIds,
              agreementText: wording,
              acceptanceId: generateUUID(),
              acceptedAt: new Date().toISOString(),
            }
          : null
      ),
    [showId, wording, dogIds]
  );
  return { agreed: !!acceptance, acceptance, setAgreed };
}
