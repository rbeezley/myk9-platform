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

interface Args {
  showId: string | undefined;
  /** The dogs with a class in this entry. */
  dogIds: readonly string[];
  /** Her tick; undefined when it is not ticked or the show has no registry to agree to. */
  acceptance: AgreementAcceptance | undefined;
  /** Each dog's owner on file here, who signed the paper form staff hold. */
  dogs: readonly { id: string; ownerId?: string | null | undefined }[];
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
  acceptance,
  dogs,
  staff,
  canFileOffline,
  recordWaivers,
}: Args): () => Promise<PaperWaiverFiling | undefined> {
  return useCallback(async () => {
    const waivers = await recordWaivers();
    if (!showId || !acceptance || dogIds.length === 0) return waivers;
    const signers = staff
      ? Object.fromEntries(
          dogs.flatMap(dog =>
            dog.ownerId && dogIds.includes(dog.id) ? [[dog.id, dog.ownerId] as const] : []
          )
        )
      : undefined;
    const signed = {
      acceptanceId: acceptance.acceptanceId,
      agreementText: acceptance.agreementText,
      acceptedAt: acceptance.acceptedAt,
      signers,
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
    return waivers;
  }, [showId, dogIds, acceptance, dogs, staff, canFileOffline, recordWaivers]);
}
