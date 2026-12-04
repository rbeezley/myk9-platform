import React from 'react';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Label } from '@/components/ui/label';
import { RequiredMark } from '@/components/common/RequiredMark';
import { FieldError, useFieldError } from '@/components/forms';
import { toLocalDate, toLocalDateOnly } from '@/utils/date-format';
import { entryWindowDay, type PickedEntryMoment } from '@/features/_shared/entryWindowMoment';

interface ShowDatesFieldsProps {
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  /** The entry window's days (`YYYY-MM-DD`, or a stored value naming one) and `HH:MM` times. */
  entryOpenDay?: string | undefined;
  entryOpenTime?: string | undefined;
  entryCloseDay?: string | undefined;
  entryCloseTime?: string | undefined;
  /** Both are needed unless `showDatesSlot` replaces the show-date picker. */
  onStartDateChange?: ((date: Date | undefined) => void) | undefined;
  onEndDateChange?: ((date: Date | undefined) => void) | undefined;
  /**
   * Replaces the show-date picker. Edit Show passes the dates as text, because a show's
   * dates are its trials' dates (MYK9-2131) and are changed on the trials.
   */
  showDatesSlot?: React.ReactNode;
  /** MYK9-2679: the picked day and typed time, separately; undefined when cleared. */
  onEntryOpenChange: (moment: PickedEntryMoment | undefined) => void;
  onEntryCloseChange: (moment: PickedEntryMoment | undefined) => void;
  /** Shown under the show dates, e.g. "Start date must be before end date". */
  datesError?: string | undefined;
  /** Shown under the entry period. */
  entryError?: string | undefined;
  /** Edit Show keeps the required end date while a new entry range is being picked. */
  keepEndWhilePicking?: boolean | undefined;
}

const noop = () => undefined;

/** The picker's local-midnight Date for a day; the time travels separately (MYK9-2679). */
function dayAsLocalDate(value: string | undefined): Date | undefined {
  const day = value ? entryWindowDay(toLocalDateOnly(value)) : null;
  return day ? toLocalDate(day) : undefined;
}

/**
 * Show dates and the entry period: the ONE date control, used by the creation
 * wizard and by Edit Show alike (MYK9-931, M1). Create used a range picker while
 * edit used four separate date-time pickers for the same four values.
 */
export const ShowDatesFields: React.FC<ShowDatesFieldsProps> = ({
  startDate,
  endDate,
  entryOpenDay,
  entryOpenTime,
  entryCloseDay,
  entryCloseTime,
  onStartDateChange,
  onEndDateChange,
  onEntryOpenChange,
  onEntryCloseChange,
  showDatesSlot,
  datesError,
  entryError,
  keepEndWhilePicking = false,
}) => {
  // The wizard shows a required-field error here through its provider; Edit Show passes
  // `datesError` / `entryError` directly.
  const datesField = useFieldError('show-dates', datesError);
  const entryField = useFieldError('show-entry-period', entryError);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {showDatesSlot ? (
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
            {...datesField.controlProps}
          />
          <FieldError field="show-dates" message={datesError} />
        </div>
      )}

      <div className="space-y-2 md:col-span-2" data-testid="show-entry-period-field">
        {/* MYK9-716: a draft may be saved without an entry window; publishing
          requires one, so the field says so instead of carrying an asterisk. */}
        <Label htmlFor="show-entry-period">Entry Period</Label>
        <p className="text-sm text-muted-foreground">Needed before the show can be published.</p>
        <DateRangePicker
          id="show-entry-period"
          startDate={dayAsLocalDate(entryOpenDay)}
          endDate={dayAsLocalDate(entryCloseDay)}
          startTimeValue={entryOpenTime}
          endTimeValue={entryCloseTime}
          onStartMomentChange={onEntryOpenChange}
          onEndMomentChange={onEntryCloseChange}
          startLabel="Opens"
          endLabel="Closes"
          placeholder="Select entry open and close dates"
          startDefaultTime="8:00 AM"
          endDefaultTime="11:59 PM"
          keepEndWhilePicking={keepEndWhilePicking}
          {...entryField.controlProps}
        />
        <FieldError field="show-entry-period" message={entryError} />
      </div>
    </div>
  );
};
