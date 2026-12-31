import { useCallback } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { hasUnsentDog, serverOutOfReach } from '@/features/registration/entrySaveTarget';
import type { PaperWaiverFiling } from '@/features/waivers/queuePaperWaivers';
import { deviceIsOffline } from '@/features/waivers/knownShowWaivers';
import { AgreementUnreachableError, recordEntryAgreement } from './entryAgreementRecord';

interface Args {
  showId: string | undefined;
  /** The dogs with a class in this entry. */
  dogIds: readonly string[];
  /** The wording on screen; undefined when the show has no registry to agree to. */
  agreementText: string | undefined;
  agreed: boolean;
  /** Staff keying an entry confirm a signed paper form. */
  staff: boolean;
  /** This entry can be saved on the device, so its record can wait there too. */
  canFileOffline: boolean;
  recordWaivers: () => Promise<PaperWaiverFiling | undefined>;
}

/**
 * MYK9-3832: everything signed is recorded right before the entry is filed or paid: the club
 * waivers, then the registry's entry agreement. What could not reach the server comes back as a
 * filing for the desk to save with the entry.
 */
export function useRecordAcceptances({
  showId,
  dogIds,
  agreementText,
  agreed,
  staff,
  canFileOffline,
  recordWaivers,
}: Args): () => Promise<PaperWaiverFiling | undefined> {
  return useCallback(async () => {
    const waivers = await recordWaivers();
    if (!showId || !agreementText || !agreed || dogIds.length === 0) return waivers;
    const queued = (): PaperWaiverFiling => ({
      ...(waivers ?? { waiverVersionIds: [] }),
      entryAgreementText: agreementText,
    });
    if (
      canFileOffline &&
      (waivers !== undefined ||
        serverOutOfReach() ||
        deviceIsOffline(onlineManager.isOnline()) ||
        (await hasUnsentDog([...dogIds])))
    ) {
      return queued();
    }
    try {
      await recordEntryAgreement({
        showId,
        dogIds,
        method: staff ? 'paper' : 'online',
        agreementText,
      });
    } catch (error) {
      if (canFileOffline && error instanceof AgreementUnreachableError) return queued();
      throw error;
    }
    return waivers;
  }, [showId, dogIds, agreementText, agreed, staff, canFileOffline, recordWaivers]);
}
