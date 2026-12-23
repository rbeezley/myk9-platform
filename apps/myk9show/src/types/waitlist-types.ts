// Types for the wait list and judge-day capacity system

export type MailInStrategy = 'fixed' | 'percentage' | 'deadline' | 'none';

export interface WaitListShowConfig {
  defaultJudgeDayCapacity: number;
  mailInStrategy: MailInStrategy;
  mailInValue: number | null;
  mailInDeadline: string | null; // ISO date
  mailInAutoRelease: boolean;
  mailInReleaseDate: string | null; // ISO date
  waitlistPaymentDeadlineHours: number;
  /** MYK9-3059: most entries the show's waitlist holds; null = no limit. */
  waitlistLimit: number | null;
  /** MYK9-3059: closing day (YYYY-MM-DD) and clock time (HH:MM); null day = closes with entries. */
  waitlistCloseDate: string | null;
  waitlistCloseTime: string | null;
  /** The show's entry close day (YYYY-MM-DD), read-only here: the waitlist cannot outlive entries. */
  entryCloseDate?: string | null;
  entryCloseTime?: string | null;
}

export interface JudgeDayCapacity {
  judgeId: string;
  judgeName: string;
  showDate: string; // ISO date
  capacity: number;
  confirmedCount: number;
  waitlistCount: number;
  mailInReserved: number;
  availableSpots: number;
  classIds: string[];
  classNames: string[];
}

export interface WaitListEntry {
  id: string;
  classId: string;
  className: string;
  showName: string;
  /** The class's show, so the show page can list only its own places. Exhibitor reads only. */
  showId?: string | null;
  exhibitorId: string;
  exhibitorName: string;
  dogId: string | null;
  dogName: string;
  handlerId: string | null;
  position: number;
  status: 'waiting' | 'offered' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
  /** Mail-in offers remain held until staff records payment or withdraws them. */
  joinedVia: 'online' | 'mail_in' | null;
  offeredAt: string | null;
  offerExpiresAt: string | null;
  /** The class's trial timezone, resolved through getTrialTimezone. Exhibitor reads only. */
  trialTimezone?: string;
  /** The class's trial day, `YYYY-MM-DD` (MYK9-3179). Exhibitor reads only. */
  trialDate?: string | null;
  promotedEntryId: string | null;
  createdAt: string;
}
