/**
 * One day of signed-in accounts and signed-out devices (MYK9-3351): the peaks, the controls and the
 * chart or table.
 *
 * INTENT: a failed read says so and shows no numbers. A quiet day reads as zero; a day or stretch
 * with no count says no count was recorded. The card says what is counted, load-test users included.
 */
import { useState } from 'react';
import {
  buildSlots,
  hasSignedOut,
  opensDuringDay,
  peakSlot,
  rangeWindow,
  type PresenceRange,
} from '@/features/admin-system-health/presenceDay';
import { formatTime, formatWeekdayMonthDay } from '@/lib/format/dates';
import { calendarDateInTimeZone } from '@/utils/calendarDate';
import { usePresenceDay } from '@/features/admin-system-health/usePresenceDay';
import { ActiveUsersChart, ActiveUsersTable, ChartLegend, CountStepper } from './ActiveUsersChart';
import { ActiveUsersControls } from './ActiveUsersControls';

/** Central, the same zone the daily peaks are grouped by. */
const clockTime = (at: number | string) => formatTime(new Date(at), 'America/Chicago');

/** The Central calendar day of a count, "Mon, Dec 21". */
const countDay = (at: string) =>
  formatWeekdayMonthDay(calendarDateInTimeZone(new Date(at), 'America/Chicago'));

export function ActiveUsersDay({
  day,
  showId,
  onDay,
  onShow,
}: {
  day: string | null;
  showId: string | null;
  onDay: (day: string | null) => void;
  onShow: (showId: string | null) => void;
}) {
  const { data, isLoading, error, refetch, dataUpdatedAt } = usePresenceDay(day, showId);
  const [picked, setPicked] = useState<PresenceRange>('full');
  const [asTable, setAsTable] = useState(false);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading the day chart</p>;
  if (error || !data) {
    return (
      <p className="text-sm text-destructive">
        Couldn&rsquo;t read this day&rsquo;s counts.{' '}
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={() => void refetch()}
        >
          Try again
        </button>{' '}
        {day !== null && (
          <button
            type="button"
            className="underline underline-offset-4"
            onClick={() => onDay(null)}
          >
            Back to today
          </button>
        )}
      </p>
    );
  }

  // Judge "not counted yet" against when the counts were read, not against a later render.
  const now = dataUpdatedAt;
  const slots = buildSlots(data, now);
  const peak = peakSlot(slots);
  const opens = opensDuringDay(data);
  const opensAt = opens && data.entry_opens_at ? Date.parse(data.entry_opens_at) : null;
  const ranges: { id: PresenceRange; label: string }[] = [{ id: 'full', label: 'Full day' }];
  if (opens) ranges.unshift({ id: 'opening', label: 'Around opening' });
  if (data.day === data.today) ranges.push({ id: 'recent', label: 'Last 2 hours' });
  const range = ranges.some(r => r.id === picked) ? picked : 'full';
  const bounds = rangeWindow(data, range, now);
  const visible = slots.filter(s => s.t >= bounds[0] && s.t <= bounds[1]);
  const showName = data.shows.find(s => s.show_id === showId)?.name ?? 'all shows';
  const startsUnclear =
    data.zeros_recorded_since === null ||
    Date.parse(data.day_start) < Date.parse(data.zeros_recorded_since);
  const summaryText = peak ? `peak ${peak.users} at ${clockTime(peak.t)}` : 'no count was recorded';
  const signedOutPeak = peakSlot(slots, 'signedOut');
  const signedOutText = signedOutPeak
    ? ` Signed-out devices: peak ${signedOutPeak.users} at ${clockTime(signedOutPeak.t)}.`
    : hasSignedOut(slots)
      ? ''
      : ' Signed-out devices were not counted.';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="flex items-baseline gap-2">
          <span className="font-mono text-3xl font-semibold tabular-nums">
            {peak ? peak.users : '-'}
          </span>
          <span className="text-sm text-muted-foreground">
            {peak && peak.users > 0
              ? `signed-in peak on ${formatWeekdayMonthDay(data.day)}, at ${clockTime(peak.t)}`
              : peak
                ? `no signed-in accounts on ${formatWeekdayMonthDay(data.day)}`
                : `no count was recorded on ${formatWeekdayMonthDay(data.day)}`}
          </span>
        </p>
        {signedOutPeak && (
          <p className="flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums">
              {signedOutPeak.users}
            </span>
            <span className="text-sm text-muted-foreground">
              signed-out devices at most, at {clockTime(signedOutPeak.t)}
            </span>
          </p>
        )}
        {data.last_count_at && (
          <p className="text-xs text-muted-foreground">
            Latest count, all shows: {countDay(data.last_count_at)}, {clockTime(data.last_count_at)}{' '}
            Central
          </p>
        )}
      </div>
      <ActiveUsersControls
        day={data.day}
        today={data.today}
        onDay={onDay}
        shows={data.shows}
        showId={showId}
        onShow={onShow}
        ranges={ranges}
        range={range}
        onRange={setPicked}
        asTable={asTable}
        onAsTable={setAsTable}
      />
      {asTable ? (
        <ActiveUsersTable slots={slots} opensAt={opensAt} />
      ) : (
        <>
          <ChartLegend signedOut={hasSignedOut(slots)} />
          <ActiveUsersChart
            slots={visible}
            bounds={bounds}
            opensAt={opensAt}
            label={`Signed-in accounts on ${formatWeekdayMonthDay(data.day)}, ${showName}, Central time: ${summaryText}.${signedOutText}`}
          />
          <CountStepper slots={visible} />
        </>
      )}
      <p className="text-xs text-muted-foreground">
        Signed-in accounts that had the app open in the 5 minutes before a count. One account on two
        devices counts once, and a show counts only devices inside it. Load-test users are included.
        Counts run every 5 minutes, so a shorter spike can be missed. A shaded gap means no count
        was recorded.
        {startsUnclear && ' On this day, a quiet time and a missed count may look the same.'}
      </p>
      <p className="text-xs text-muted-foreground">
        Signed-out devices: open devices that are not signed in. Nobody is identified. The two lines
        are never added together, because one person can be in both. Just after 3 AM Central one
        device can count twice, so the signed-out peak leaves that count out.
      </p>
    </div>
  );
}
