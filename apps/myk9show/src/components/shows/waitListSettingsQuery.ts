/**
 * The show's wait list settings read, shared by the settings card that edits
 * them and the offer dialog that states the offer window (MYK9-1002).
 * NOTE: the columns are added by migration 114 but the Supabase generated
 * types do not know about them yet. Cast via ShowCapacityRow.
 */

import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { WaitListShowConfig, MailInStrategy } from '@/types/waitlist-types';
import { entryPickDay } from '@/features/_shared/entryWindowPick';
import {
  DEFAULT_ENTRY_CLOSE_TIME,
  DEFAULT_ENTRY_OPEN_TIME,
  normalizeEntryTime,
} from '@/features/_shared/entryWindowMoment';
import { waitListSettingsKey, type WaitListSettings } from './useWaitListSwitch';

interface ShowCapacityRow {
  default_judge_day_capacity: number | null;
  mail_in_strategy: MailInStrategy | null;
  mail_in_value: number | null;
  mail_in_deadline: string | null;
  mail_in_auto_release: boolean | null;
  mail_in_release_date: string | null;
  waitlist_payment_deadline_hours: number | null;
  waitlist_limit: number | null;
  waitlist_close_date: string | null;
  waitlist_close_time: string | null;
  entry_close_date: string | null;
  entry_close_time: string | null;
  waitlist_auto_offer: boolean | null;
  allow_waitlist: boolean | null;
  entry_method: string | null;
  entry_open_date: string | null;
  entry_open_time: string | null;
  draw_close_date: string | null;
  draw_close_time: string | null;
  draw_held_on: string | null;
  draw_held_time: string | null;
  draw_held_place: string | null;
}

function rowToConfig(row: ShowCapacityRow): WaitListShowConfig {
  return {
    defaultJudgeDayCapacity: row.default_judge_day_capacity ?? 125,
    mailInStrategy: row.mail_in_strategy ?? 'none',
    mailInValue: row.mail_in_value,
    mailInDeadline: row.mail_in_deadline,
    mailInAutoRelease: row.mail_in_auto_release ?? false,
    mailInReleaseDate: row.mail_in_release_date,
    waitlistPaymentDeadlineHours: row.waitlist_payment_deadline_hours ?? 48,
    waitlistLimit: row.waitlist_limit,
    waitlistCloseDate: entryPickDay(row.waitlist_close_date),
    entryCloseDate: entryPickDay(row.entry_close_date),
    entryCloseTime: row.entry_close_time
      ? normalizeEntryTime(row.entry_close_time, DEFAULT_ENTRY_CLOSE_TIME)
      : null,
    waitlistCloseTime: row.waitlist_close_time
      ? normalizeEntryTime(row.waitlist_close_time, DEFAULT_ENTRY_CLOSE_TIME)
      : null,
  };
}

export const waitListSettingsQueryOptions = (showId: string) =>
  queryOptions({
    queryKey: waitListSettingsKey(showId),
    queryFn: async (): Promise<WaitListSettings> => {
      const { data: row, error } = await supabase
        .from('shows')
        .select(
          'default_judge_day_capacity, mail_in_strategy, mail_in_value, mail_in_deadline, mail_in_auto_release, mail_in_release_date, waitlist_payment_deadline_hours, waitlist_limit, waitlist_close_date, waitlist_close_time, entry_close_date, entry_close_time, waitlist_auto_offer, allow_waitlist, entry_method, entry_open_date, entry_open_time, draw_close_date, draw_close_time, draw_held_on, draw_held_time, draw_held_place'
        )
        .eq('id', showId)
        .single();

      if (error) throw error;
      const capacityRow = row as unknown as ShowCapacityRow;
      return {
        config: rowToConfig(capacityRow),
        autoOffer: capacityRow.waitlist_auto_offer ?? true,
        allowWaitlists: capacityRow.allow_waitlist ?? false,
        entryMethod: capacityRow.entry_method === 'random_draw' ? 'random_draw' : 'first_received',
        drawHeld: {
          on: capacityRow.draw_held_on,
          time: capacityRow.draw_held_time
            ? normalizeEntryTime(capacityRow.draw_held_time, DEFAULT_ENTRY_CLOSE_TIME)
            : null,
          place: capacityRow.draw_held_place,
        },
        drawPeriod: {
          closeDate: entryPickDay(capacityRow.draw_close_date),
          closeTime: capacityRow.draw_close_time
            ? normalizeEntryTime(capacityRow.draw_close_time, DEFAULT_ENTRY_CLOSE_TIME)
            : null,
          entryOpenDate: entryPickDay(capacityRow.entry_open_date),
          entryOpenTime: capacityRow.entry_open_time
            ? normalizeEntryTime(capacityRow.entry_open_time, DEFAULT_ENTRY_OPEN_TIME)
            : null,
        },
      };
    },
    enabled: !!showId,
  });
