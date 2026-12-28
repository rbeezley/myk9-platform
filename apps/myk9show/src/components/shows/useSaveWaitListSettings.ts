/**
 * What Save Changes writes for the Waitlist Settings card (MYK9-3184, MYK9-3697). Every field on the card is staged and written
 * together, so the card never mixes self-saving fields with staged ones (owner rule, 2026-12-17).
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
import { drawStateKey } from './drawState';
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
    readonly detail: { code?: string; message?: string } | null
  ) {
    super(detail?.message ?? 'The waitlist settings were not saved');
  }
}

/** The columns each config field writes. Only the fields that moved are sent (a stale second device keeps its own edits). */
export function configPayload(
  next: WaitListShowConfig,
  stored: WaitListShowConfig
): TablesUpdate<'shows'> {
  const payload: TablesUpdate<'shows'> = {};
  const moved = (key: keyof WaitListShowConfig) => next[key] !== stored[key];
  if (moved('defaultJudgeDayCapacity'))
    payload.default_judge_day_capacity = next.defaultJudgeDayCapacity;
  // The legacy "deadline" strategy reads as None; saving clears it.
  if (moved('mailInStrategy') || stored.mailInStrategy === 'deadline') {
    payload.mail_in_strategy = next.mailInStrategy === 'deadline' ? 'none' : next.mailInStrategy;
    payload.mail_in_deadline = null;
  }
  if (moved('mailInValue')) payload.mail_in_value = next.mailInValue;
  if (moved('mailInAutoRelease')) payload.mail_in_auto_release = next.mailInAutoRelease;
  if (moved('mailInReleaseDate')) payload.mail_in_release_date = next.mailInReleaseDate;
  if (moved('waitlistPaymentDeadlineHours'))
    payload.waitlist_payment_deadline_hours = next.waitlistPaymentDeadlineHours;
  if (moved('waitlistLimit')) payload.waitlist_limit = next.waitlistLimit;
  if (moved('waitlistCloseDate') || moved('waitlistCloseTime')) {
    payload.waitlist_close_date = next.waitlistCloseDate;
    payload.waitlist_close_time = next.waitlistCloseDate ? next.waitlistCloseTime : null;
  }
  return payload;
}

function settingsPayload(draft: WaitListDraft, stored: WaitListSettings): TablesUpdate<'shows'> {
  return {
    ...configPayload(draft.config, stored.config),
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
    networkMode: 'always',
    mutationFn: async (draft: WaitListDraft) => {
      if (!stored) throw new WaitListSaveError('settings', null);
      // The two writes are separate, so each runs its own follow-ups the moment it lands: a later
      // refusal must not leave the half that did save without them.
      const writeSettings = async () => {
        const payload = settingsPayload(draft, stored);
        if (Object.keys(payload).length === 0) return;
        const { data: updated, error } = await supabase
          .from('shows')
          .update(payload)
          .eq('id', showId)
          .select('id');
        if (error) throw new WaitListSaveError('settings', error);
        // A permission refusal can come back as success with no row changed.
        if (updated?.length !== 1) throw new WaitListSaveError('settings', null);
        if ('allow_waitlist' in payload) void syncTable?.('shows');
        // The size, closing time and the show-wide switch change the server's Full / waitlist decision
        // (MYK9-3059, MYK9-1019): the wizard's and the cart's reads, and the show row Edit class reads.
        void queryClient.invalidateQueries({ queryKey: classAvailabilityQueryKey(showId) });
        // The Waitlist tab's Full / spots-available cards are computed from these settings.
        void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
      };
      const writeMethod = async () => {
        try {
          await saveEntryMethod(showId, draft.entryMethod);
        } catch (error) {
          throw new WaitListSaveError('entryMethod', error as { code?: string; message?: string });
        }
        void reconfirmShowPhase(showId, { changed: true });
        void queryClient.invalidateQueries({ queryKey: showEntryMethodKey(showId) });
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
      // Write the saved values into the cache, so the card reads clean at once instead of waiting
      // on the refetch below. The legacy "deadline" strategy was cleared to none.
      queryClient.setQueryData<WaitListSettings>(waitListSettingsKey(showId), current =>
        current
          ? {
              ...current,
              config: {
                ...draft.config,
                // Not written here: entries close as stored (Edit show can move it).
                entryCloseDate: current.config.entryCloseDate ?? null,
                entryCloseTime: current.config.entryCloseTime ?? null,
                // The legacy "deadline" strategy was cleared to none, with its date.
                mailInStrategy:
                  draft.config.mailInStrategy === 'deadline' ? 'none' : draft.config.mailInStrategy,
                mailInDeadline: null,
              },
              allowWaitlists: draft.allowWaitlists,
              autoOffer: draft.autoOffer,
              entryMethod: draft.entryMethod,
            }
          : current
      );
    },
    // One of the two writes can land before the other fails: read what is really stored.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      // MYK9-3423: the entry method decides the Random draw row and reminder.
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
    },
  });
}
