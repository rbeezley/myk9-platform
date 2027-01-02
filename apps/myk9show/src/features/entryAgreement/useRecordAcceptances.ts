import { useCallback } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { hasUnsentDog, serverOutOfReach } from '@/features/registration/entrySaveTarget';
import type { PaperWaiverFiling } from '@/features/waivers/queuePaperWaivers';
import { deviceIsOffline } from '@/features/waivers/knownShowWaivers';
import {
  AgreementUnreachableError,
  recordEntryAgreement,
  type AgreementAcceptance,
} from './entryAgreementRecord';
import { rememberRecordedAgreement } from './agreementCarryOver';

interface Args {
  showId: string | undefined;
  /** The dogs with a class in this entry. */
  dogIds: readonly string[];
  /** Her tick; undefined when it is not ticked or the show has no registry to agree to. */
  acceptance: AgreementAcceptance | undefined;
  /** Staff keying an entry confirm a signed paper form. */
  staff: boolean;
  /** This entry can be saved on the device, so its record can wait there too. */
  canFileOffline: boolean;
  recordWaivers: () => Promise<PaperWaiverFiling | undefined>;
  /** The signed-in account, so /cart reuses her recorded agreement only for her (MYK9-3920). */
  userId?: string | undefined;
}

/**
 * MYK9-3832: everything signed is recorded right before the entry is filed or paid: the club
 * waivers, then the registry's entry agreement. What could not reach the server comes back as a
 * filing for the desk to save with the entry.
 */
export function useRecordAcceptances({
  showId,
  dogIds,
  acceptance,
  staff,
  canFileOffline,
  recordWaivers,
  userId,
}: Args): () => Promise<PaperWaiverFiling | undefined> {
  return useCallback(async () => {
    const waivers = await recordWaivers();
    if (!showId || !acceptance || dogIds.length === 0) return waivers;
    const signed = {
      acceptanceId: acceptance.acceptanceId,
      agreementText: acceptance.agreementText,
      acceptedAt: acceptance.acceptedAt,
    };
    const queued = (): PaperWaiverFiling => ({
      ...(waivers ?? { waiverVersionIds: [] }),
      entryAgreement: signed,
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
        ...signed,
        showId,
        dogIds,
        method: staff ? 'paper' : 'online',
      });
    } catch (error) {
      if (canFileOffline && error instanceof AgreementUnreachableError) return queued();
      throw error;
    }
    // MYK9-3920: her own online agreement, now on the server, stands on /cart too.
    if (!staff && userId) {
      rememberRecordedAgreement({ ...signed, userId, showId, dogIds, recordedAtMs: Date.now() });
    }
    return waivers;
  }, [showId, dogIds, acceptance, staff, canFileOffline, recordWaivers, userId]);
}
