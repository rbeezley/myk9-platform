/**
 * The Waitlist Settings card's one Save (MYK9-3184). Every field on the card is staged and written
 * together, so the card never mixes self-saving fields with a Save button (owner rule, 2026-12-17).
 *
 * The entry method goes through its own guarded write (`saveEntryMethod`). Random draw refuses to
 * coexist with a mail-in reservation, so the two writes run in the order that keeps each one legal:
 * the settings first when moving to random draw (the reservation is cleared), the method first when
 * leaving it (fixed and percentage reservations are allowed again).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { reconfirmShowPhase, showEntryMethodKey } from '@/features/registration/useShowEntryMethod';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import type { WaitListShowConfig } from '@/types/waitlist-types';
import type { TablesUpdate } from '@/types/supabase';
import { saveEntryMethod } from './saveEntryMethod';
import { waitListSettingsKey, type EntryMethod, type WaitListSettings } from './useWaitListSwitch';

/** What the card stages: every setting on it. */
export interface WaitListDraft {
  config: WaitListShowConfig;
  allowWaitlists: boolean;
  autoOffer: boolean;
  entryMethod: EntryMethod;
}

/** A failed write, and which of the two writes it was. */
export class WaitListSaveError extends Error {
  constructor(
    readonly step: 'entryMethod' | 'settings',
    readonly cause: { code?: string; message?: string } | null
  ) {
    super(cause?.message ?? 'The waitlist settings were not saved');
  }
}

function settingsPayload(draft: WaitListDraft, stored: WaitListSettings): TablesUpdate<'shows'> {
  const { config } = draft;
  return {
    default_judge_day_capacity: config.defaultJudgeDayCapacity,
    mail_in_strategy: config.mailInStrategy === 'deadline' ? 'none' : config.mailInStrategy,
    mail_in_value: config.mailInValue,
    mail_in_deadline: null,
    mail_in_auto_release: config.mailInAutoRelease,
    mail_in_release_date: config.mailInReleaseDate,
    waitlist_payment_deadline_hours: config.waitlistPaymentDeadlineHours,
    waitlist_limit: config.waitlistLimit,
    waitlist_close_date: config.waitlistCloseDate,
    waitlist_close_time: config.waitlistCloseDate ? config.waitlistCloseTime : null,
    // Only the switches that moved, so a save never overwrites another device's change to the other.
    ...(draft.allowWaitlists !== stored.allowWaitlists && { allow_waitlist: draft.allowWaitlists }),
    ...(draft.autoOffer !== stored.autoOffer && { waitlist_auto_offer: draft.autoOffer }),
  };
}

export function useSaveWaitListSettings(showId: string, stored: WaitListSettings | undefined) {
  const queryClient = useQueryClient();
  // Optional: the provider wraps the app; a test without it simply skips the pull.
  const syncTable = useOptionalReplicationSyncActions()?.syncTable;

  return useMutation({
    mutationFn: async (draft: WaitListDraft) => {
      if (!stored) throw new WaitListSaveError('settings', null);
      const writeSettings = async () => {
        const { error } = await supabase
          .from('shows')
          .update(settingsPayload(draft, stored))
          .eq('id', showId);
        if (error) throw new WaitListSaveError('settings', error);
      };
      const writeMethod = async () => {
        try {
          await saveEntryMethod(showId, draft.entryMethod);
        } catch (error) {
          throw new WaitListSaveError('entryMethod', error as { code?: string; message?: string });
        }
      };
      if (draft.entryMethod === stored.entryMethod) {
        await writeSettings();
      } else if (draft.entryMethod === 'random_draw') {
        await writeSettings();
        await writeMethod();
      } else {
        await writeMethod();
        await writeSettings();
      }
    },
    onSuccess: (_result, draft) => {
      if (!stored) return;
      // Write the saved values into the cache first, so the card reads clean at once instead of
      // waiting on the refetch below.
      queryClient.setQueryData<WaitListSettings>(waitListSettingsKey(showId), current =>
        current
          ? {
              ...current,
              config: draft.config,
              allowWaitlists: draft.allowWaitlists,
              autoOffer: draft.autoOffer,
              entryMethod: draft.entryMethod,
            }
          : current
      );
      if (draft.entryMethod !== stored.entryMethod) {
        void reconfirmShowPhase(showId, { changed: true });
        void queryClient.invalidateQueries({ queryKey: showEntryMethodKey(showId) });
      }
      if (draft.allowWaitlists !== stored.allowWaitlists) void syncTable?.('shows');
      // The size, closing time and the show-wide switch change the server's Full / waitlist decision
      // (MYK9-3059, MYK9-1019): the wizard's and the cart's reads, and the show row Edit class reads.
      void queryClient.invalidateQueries({ queryKey: classAvailabilityQueryKey(showId) });
      // The Waitlist tab's Full / spots-available cards are computed from these settings.
      void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
    },
    // One of the two writes can land before the other fails: read what is really stored.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) }),
  });
}
