import React from 'react';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Label } from '@/components/ui/label';
import { RequiredMark } from '@/components/common/RequiredMark';
import { FieldError, useFieldError } from '@/components/forms';
import { entryPickToDate, type EntryWindowPick } from '@/features/_shared/entryWindowPick';

interface ShowDatesFieldsProps {
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  /** The entry window's ends as stored: the day and the `HH:MM` time (MYK9-2679). */
  entryOpen?: EntryWindowPick | undefined;
  entryClose?: EntryWindowPick | undefined;
  /** Both are needed unless `showDatesSlot` replaces the show-date picker. */
  onStartDateChange?: ((date: Date | undefined) => void) | undefined;
  onEndDateChange?: ((date: Date | undefined) => void) | undefined;
  /**
   * Replaces the show-date picker. Edit Show passes the dates as text, because a show's
   * dates are its trials' dates (MYK9-2131) and are changed on the trials.
   */
  showDatesSlot?: React.ReactNode;
  /** The day clicked and the time typed, apart; never read off a converted Date. */
  onEntryOpenChange: (pick: EntryWindowPick | undefined) => void;
  onEntryCloseChange: (pick: EntryWindowPick | undefined) => void;
  /** Shown under the show dates, e.g. "Start date must be before end date". */
  datesError?: string | undefined;
  /** Shown under the entry period. */
  entryError?: string | undefined;
  /** Drops the publishing note for a show that is past publishing (MYK9-3499). */
  published?: boolean | undefined;
  /**
   * Edit Show's show dates are date-only and its end date is required, so it keeps the end
   * date while a new range is being picked. The entry period always shows its times, which
   * every save keeps (MYK9-2679).
   */
  dateOnly?: boolean | undefined;
  /**
   * Which half to render: the create wizard asks for the show dates on Basics and the
   * entry period on Entries (MYK9-3047). Edit Show renders both.
   */
  part?: 'all' | 'show' | 'entry' | undefined;
}

const noop = () => undefined;

/**
 * Show dates and the entry period: the ONE date control, used by the creation
 * wizard and by Edit Show alike (MYK9-931, M1). Create used a range picker while
 * edit used four separate date-time pickers for the same four values.
 */
export const ShowDatesFields: React.FC<ShowDatesFieldsProps> = ({
  startDate,
  endDate,
  entryOpen,
  entryClose,
  onStartDateChange,
  onEndDateChange,
  onEntryOpenChange,
  onEntryCloseChange,
  showDatesSlot,
  datesError,
  entryError,
  dateOnly = false,
  published = false,
  part = 'all',
}) => {
  // The wizard shows a required-field error here through its provider; Edit Show passes
  // `datesError` / `entryError` directly.
  const datesField = useFieldError('show-dates', datesError);
  const entryField = useFieldError('show-entry-period', entryError);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {part === 'entry' ? null : showDatesSlot ? (
        <div className="space-y-2 md:col-span-2" data-testid="show-dates-readonly">
          {showDatesSlot}
        </div>
      ) : (
        <div className="space-y-2 md:col-span-2" data-testid="show-dates-field">
          <Label htmlFor="show-dates">
            Show Dates
            <RequiredMark />
          </Label>
          <DateRangePicker
            id="show-dates"
            startDate={startDate}
            endDate={endDate}
            onStartDateChange={onStartDateChange ?? noop}
            onEndDateChange={onEndDateChange ?? noop}
            startLabel="Start"
            endLabel="End"
            placeholder="Select show start and end dates"
            startDefaultTime="8:00 AM"
            endDefaultTime="5:00 PM"
            showTime={!dateOnly}
            keepEndWhilePicking={dateOnly}
            {...datesField.controlProps}
          />
          <FieldError field="show-dates" message={datesError} />
        </div>
      )}

      {part !== 'show' && (
        <div className="space-y-2 md:col-span-2" data-testid="show-entry-period-field">
          {/* MYK9-716: a draft may be saved without an entry window; publishing
          requires one, so the field says so instead of carrying an asterisk. */}
          <Label htmlFor="show-entry-period">Entry Period</Label>
          {!published && (
            <p className="text-sm text-muted-foreground">
              Needed before the show can be published.
            </p>
          )}
          <DateRangePicker
            id="show-entry-period"
            // Two dates and times do not fit one line on a phone.
            className="h-auto min-h-11 whitespace-normal"
            startDate={entryOpen ? entryPickToDate(entryOpen) : undefined}
            endDate={entryClose ? entryPickToDate(entryClose) : undefined}
            startClock={entryOpen?.time}
            endClock={entryClose?.time}
            onStartDateChange={(date, pick) => onEntryOpenChange(date && pick ? pick : undefined)}
            onEndDateChange={(date, pick) => onEntryCloseChange(date && pick ? pick : undefined)}
            startLabel="Opens"
            endLabel="Closes"
            placeholder="Select entry open and close dates"
            startDefaultTime="8:00 AM"
            endDefaultTime="11:59 PM"
            keepEndWhilePicking={dateOnly}
            {...entryField.controlProps}
          />
          <FieldError field="show-entry-period" message={entryError} />
        </div>
      )}
    </div>
  );
};
