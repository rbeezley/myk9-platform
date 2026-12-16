/**
 * Judge-day capacity breakdown for WaitlistManagementPage.
 *
 * The same numbers the judge-day card shows (capacity is per judge-day, not per class), so "View
 * Wait List" on a Full 3/3 card reads Entry limit 3 / Spots taken 3 / Available online 0
 * (MYK9-1004). MYK9-3062: Available online leads and a plain sentence says why dogs are waitlisted,
 * so "limit 125, 115 taken, still waitlisting" is explained by the 10 spots held for mail-in.
 */

import React from 'react';
import { StatCard, StatusIcon } from '@myk9/ui';
import { Users, Mail } from 'lucide-react';
import { formatMonthDay } from '@/lib/format/dates';
import { cn } from '@/lib/utils';
import { OVER_LIMIT_EXPLANATION, overLimitLabel } from '@/utils/overLimitLabel';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import type { ShowWaitlistState } from '@/hooks/queries/useShowWaitlistState';
import type { EntryWindowFields } from '@/features/_shared/entryWindowMoment';
import {
  entryAccessFor,
  entryAccessHeadline,
  entryAccessSentence,
  type EntryAccess,
} from './entryAccess';
import {
  availabilitySentence,
  availabilityTone,
  waitlistRefusalSentence,
  upcomingReleaseDate,
  type AvailabilityTone,
  type MailInRelease,
} from './capacityBreakdown';

interface JudgeDayStatsCardsProps {
  judgeDay: JudgeDayCapacity;
  /** The show's mail-in release setting; the capacity row does not carry it. */
  mailInRelease?: MailInRelease | undefined;
  /** The show's waitlist as the server gate reads it; null until read (MYK9-3077). */
  waitlistState?: ShowWaitlistState | null | undefined;
  /** The show's entry window (MYK9-3147); undefined while unread, which claims nothing. */
  entryWindow?: EntryWindowFields | undefined;
  /** The show's entry-window zone, to read "today" and the window in. */
  timeZone?: string | undefined;
  /** Injectable clock for tests. */
  now?: Date | undefined;
}

const TONE_CLASSES: Record<AvailabilityTone | 'closed', string> = {
  closed: 'border-border bg-muted/40',
  open: 'border-emerald-500/60 bg-emerald-500/10',
  exhausted: 'border-amber-500/60 bg-amber-500/10',
  over: 'border-destructive/60 bg-destructive/10',
};

function heldNote(held: number, releaseLabel: string | null): string {
  if (held <= 0) return '';
  return ` ${held} ${held === 1 ? 'spot is' : 'spots are'} held for mail-in entries${releaseLabel ? ` until ${releaseLabel}` : ''}.`;
}

export const JudgeDayStatsCards: React.FC<JudgeDayStatsCardsProps> = ({
  judgeDay,
  mailInRelease,
  waitlistState = null,
  entryWindow,
  timeZone = 'America/New_York',
  now,
}) => {
  // MYK9-3147: capacity says how much room is unused; the window says whether anyone can use it.
  const accessResult = entryAccessFor({
    window: entryWindow,
    timeZone,
    showDate: judgeDay.showDate,
    ...(now ? { now } : {}),
  });
  const access: EntryAccess = accessResult.access;
  const accessHeadline = entryAccessHeadline(access);
  const unusedSpots = judgeDay.capacity > 0 && judgeDay.availableSpots > 0;
  const accessSentence = entryAccessSentence(accessResult, unusedSpots);
  const tone = access === 'open' ? availabilityTone(judgeDay) : 'closed';
  // Same wording as the judge-day card (MYK9-1006): a day can sit over its limit on purpose.
  const overLimit =
    judgeDay.capacity > 0 ? overLimitLabel(judgeDay.confirmedCount, judgeDay.capacity) : null;
  // "An entry that does not fit is turned away" only makes sense while entries can still be made.
  const refusal = access === 'open' ? waitlistRefusalSentence(waitlistState) : null;
  const releaseIso = upcomingReleaseDate(mailInRelease);
  // Only meaningful while spots are actually held (the setting can outlive the reserve).
  const releaseLabel =
    releaseIso && judgeDay.mailInReserved > 0 ? formatMonthDay(releaseIso) : null;

  return (
    <div className="space-y-3" data-testid="judge-day-capacity-breakdown">
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={Users}
          title="Entry limit"
          value={judgeDay.capacity}
          color="primary"
          subtitle="Maximum for this judge-day"
        />
        <StatCard
          icon={<StatusIcon family="entry" status="accepted" decorative />}
          // MYK9-718: every entry holding a seat, as the server's capacity gate counts them,
          // including checkout holds, so it is "Spots taken", not "Entered".
          title="Spots taken"
          value={judgeDay.confirmedCount}
          color="emerald"
          subtitle="Entries and checkout holds"
        />
        <StatCard
          icon={Mail}
          title="Held for mail-in"
          value={judgeDay.mailInReserved}
          color="primary"
          subtitle={releaseLabel ? `Released ${releaseLabel}` : 'Not open to online entries'}
        />
        <StatCard
          icon={<StatusIcon family="entry" status="waitlist" decorative />}
          title="Waitlist"
          value={judgeDay.waitlistCount}
          color="amber"
          subtitle="Waiting for spots"
        />
      </div>
      <div
        className={cn('rounded-lg border-2 p-4', TONE_CLASSES[tone])}
        data-testid="available-online"
        data-tone={tone}
      >
        <p
          className={cn(
            'text-sm font-medium',
            accessHeadline ? 'text-foreground' : 'text-muted-foreground'
          )}
          data-testid="entry-access-headline"
        >
          {accessHeadline ?? 'Available online'}
        </p>
        <p className="text-3xl font-bold tabular-nums">
          {overLimit ?? judgeDay.availableSpots}
          {accessHeadline && !overLimit && ' '}
          {accessHeadline && !overLimit && (
            <span className="text-muted-foreground ml-2 text-base font-medium">
              unused {judgeDay.availableSpots === 1 ? 'spot' : 'spots'}
            </span>
          )}
        </p>
        <p className="mt-1 text-sm">
          {accessSentence ?? availabilitySentence(judgeDay, releaseLabel, waitlistState)}
          {accessSentence && heldNote(judgeDay.mailInReserved, releaseLabel)}
        </p>
        {refusal && (
          <p className="mt-1 text-sm font-medium" data-testid="waitlist-refusal">
            {refusal}
          </p>
        )}
        {overLimit && (
          <p className="text-muted-foreground mt-1 text-xs">{OVER_LIMIT_EXPLANATION}</p>
        )}
      </div>
    </div>
  );
};
