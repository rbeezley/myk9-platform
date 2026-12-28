/**
 * The Waitlist Settings card's stored values, their query key and the entry-method type.
 * The card stages every edit; Edit show's Save Changes writes them together
 * (`useSaveWaitListSettings`).
 *
 *   autoOffer       shows.waitlist_auto_offer (MYK9-1003)
 *   allowWaitlists  shows.allow_waitlist, "Allow wait lists" for the whole
 *                   show; a class with no setting of its own follows it
 *                   (MYK9-1019)
 */
import type { WaitListShowConfig } from '@/types/waitlist-types';

export interface WaitListSettings {
  config: WaitListShowConfig;
  /** shows.waitlist_auto_offer; the database default (true) is today's behaviour. */
  autoOffer: boolean;
  /** shows.allow_waitlist; the database default (false) turns full entries away. */
  allowWaitlists: boolean;
  /** shows.entry_method (MYK9-3045); the database default is first_received. */
  entryMethod: EntryMethod;
  /** MYK9-3091: the draw period end and the entry open it must follow; days YYYY-MM-DD, times HH:MM. */
  drawPeriod: DrawPeriodSettings;
  /** MYK9-3071: when and where the draw is held, printed on the premium. */
  drawHeld: DrawHeldSettings;
}

export interface DrawHeldSettings {
  /** shows.draw_held_on, YYYY-MM-DD. */
  on: string | null;
  /** shows.draw_held_time, HH:MM. */
  time: string | null;
  place: string | null;
}

export interface DrawPeriodSettings {
  /** shows.draw_close_date; null = the draw period ends when entries close. */
  closeDate: string | null;
  closeTime: string | null;
  entryOpenDate: string | null;
  entryOpenTime: string | null;
}

export type EntryMethod = 'first_received' | 'random_draw';

export const waitListSettingsKey = (showId: string) => ['waitlist-settings', showId] as const;
