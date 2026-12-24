import React from 'react';
import { formatTrialDate } from '@myk9/core';
import { startOfDay } from 'date-fns';
import { Checkbox } from '@/components/ui/checkbox';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { MoveTrials } from './useMoveTrials';
import {
  addDays,
  blockerNotice,
  datesLeftAlone,
  dayAndTime,
  trialRows,
  warningNotice,
  type Notice,
} from './moveTrialsText';

const NoticeBox: React.FC<{ notice: Notice; tone: 'stop' | 'warn' }> = ({ notice, tone }) => (
  <div
    role="alert"
    className={cn(
      'rounded-lg border-2 p-3',
      tone === 'stop' ? 'border-destructive' : 'border-amber-600'
    )}
  >
    <p className="font-semibold">{notice.title}</p>
    <p>{notice.body}</p>
  </div>
);

const Rows: React.FC<{
  heading: string;
  rows: Array<{ label: string; from: string; to: string }>;
}> = ({ heading, rows }) => (
  <table className="w-full table-fixed rounded-lg border text-left">
    <thead className="text-sm text-muted-foreground">
      <tr className="border-b">
        <th className="p-2 font-semibold">{heading}</th>
        <th className="p-2 font-semibold">Now</th>
        <th className="p-2 font-semibold">New</th>
      </tr>
    </thead>
    <tbody>
      {rows.map(row => (
        <tr key={row.label} className="border-b last:border-0 align-top">
          <th scope="row" className="p-2 font-normal">
            {row.label}
          </th>
          <td className="p-2 text-muted-foreground">{row.from}</td>
          <td className="p-2 font-semibold">{row.to}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

/** MYK9-3282: pick a new first day, see every old and new date, then move from the footer. */
export const MoveTrialsView: React.FC<{ move: MoveTrials }> = ({ move }) => {
  const { preview, moved, shiftEntryWindow } = move;

  if (moved) {
    const first = moved.trials[0]?.date ?? '';
    const last = moved.trials[moved.trials.length - 1]?.date ?? '';
    const newFirst = formatTrialDate(addDays(first, moved.delta_days));
    const newLast = formatTrialDate(addDays(last, moved.delta_days));
    return (
      <div className="p-6">
        <div role="status" className="space-y-2 rounded-lg border-2 border-green-700 p-4">
          <h3 className="text-xl font-semibold">Moved {moved.trials.length} trials</h3>
          <p>
            The show now runs{' '}
            {newFirst === newLast ? `on ${newFirst}` : `${newFirst} to ${newLast}`}.{' '}
            {moved.entriesMoved ? 'Entry dates moved too.' : 'Entry dates did not change.'}
            {moved.email_count > 0 && ' Exhibitors will be emailed.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-6">
      <h3 className="text-xl font-semibold">Move all trials</h3>
      <div className="flex flex-col items-start gap-2">
        <Label htmlFor="move-trials-day">New first day</Label>
        <DateTimePicker
          id="move-trials-day"
          value={move.day}
          onChange={move.setDay}
          placeholder="Pick the new first day"
          className="h-11 w-full sm:max-w-xs"
          // The calendar compares whole days; the server has the last word on "past".
          minDate={startOfDay(new Date())}
          disabled={move.isMoving}
        />
        <p className="text-sm text-muted-foreground">Trials keep the same spacing.</p>
      </div>

      {move.isChecking && (
        <p role="status" className="text-muted-foreground">
          Checking the new dates...
        </p>
      )}

      {preview && <Rows heading="Trial" rows={trialRows(preview)} />}

      <label className="flex min-h-11 items-center gap-3 font-semibold">
        <Checkbox
          checked={shiftEntryWindow}
          onCheckedChange={checked => move.setShiftEntryWindow(checked === true)}
          disabled={move.isMoving || (preview?.draw_ran === true && !shiftEntryWindow)}
        />
        <span>
          Also move entry opening and closing
          {preview && preview.delta_days !== 0
            ? ` by ${Math.abs(preview.delta_days)} ${Math.abs(preview.delta_days) === 1 ? 'day' : 'days'}`
            : ''}
        </span>
      </label>

      {preview &&
        (shiftEntryWindow ? (
          <Rows
            heading="Entry period"
            rows={[
              {
                label: 'Opens',
                from: dayAndTime(preview.entry_open, preview.entry_open_time),
                to: dayAndTime(preview.new_entry_open, preview.entry_open_time),
              },
              {
                label: 'Closes',
                from: dayAndTime(preview.entry_close, preview.entry_close_time),
                to: dayAndTime(preview.new_entry_close, preview.entry_close_time),
              },
              ...(preview.draw_close
                ? [
                    {
                      label: 'Draw requests close',
                      from: dayAndTime(preview.draw_close, preview.draw_close_time),
                      to: dayAndTime(preview.new_draw_close, preview.draw_close_time),
                    },
                  ]
                : []),
            ]}
          />
        ) : (
          <div>
            <p className="font-semibold">Entry dates stay the same</p>
            <p className="text-muted-foreground">
              Opens {dayAndTime(preview.entry_open, preview.entry_open_time)}. Closes{' '}
              {dayAndTime(preview.entry_close, preview.entry_close_time)}.
              {preview.draw_close &&
                ` Draw requests close ${dayAndTime(preview.draw_close, preview.draw_close_time)}.`}
            </p>
          </div>
        ))}

      {preview && (
        <div className="space-y-1 text-muted-foreground">
          <p>Classes, judges, start times and entries stay with their trials.</p>
          {preview.premium_published && (
            <p>Your premium list will be out of date until you publish it again.</p>
          )}
          {datesLeftAlone(preview).map(line => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      {move.blockerContext &&
        move.blockers.map(blocker => (
          <NoticeBox
            key={blocker.code}
            notice={blockerNotice(blocker, move.blockerContext!)}
            tone="stop"
          />
        ))}
      {preview?.warnings.map(warning => (
        <NoticeBox key={warning.code} notice={warningNotice(warning)} tone="warn" />
      ))}
      {move.notice && <NoticeBox notice={move.notice} tone="stop" />}
      {move.errorMessage && (
        <NoticeBox notice={{ title: 'Nothing was moved', body: move.errorMessage }} tone="stop" />
      )}

      {preview && preview.email_count > 0 && (
        <p className="font-semibold">
          {preview.email_count === 1
            ? '1 entered exhibitor will get an email with the new dates.'
            : `${preview.email_count} entered exhibitors will get an email with the new dates.`}
        </p>
      )}
    </div>
  );
};
