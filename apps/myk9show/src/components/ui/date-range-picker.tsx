import React, { useState, useCallback } from 'react';
import type { DateRange } from 'react-day-picker';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatClockTime, isUnresolvedClockTime, parseStoredClockTime } from '@myk9/core';
import type { PickedEntryMoment } from '@/features/_shared/entryWindowMoment';
import { pickedMoment } from './date-range-picker.parts';
import { DateRangeTimeFields } from './date-range-time-fields';
import { CalendarIcon, X } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface DateRangePickerProps {
  startDate?: Date | undefined;
  endDate?: Date | undefined;
  onStartDateChange?: ((date: Date | undefined) => void) | undefined;
  onEndDateChange?: ((date: Date | undefined) => void) | undefined;
  /**
   * MYK9-2679 parts mode: the picked calendar day and the typed time as `HH:MM`, handed over
   * separately and never read back from a converted `Date` (which moves a 5:00 PM Los Angeles
   * pick to the next UTC day and a spring-forward 2:30 AM to 3:30 AM). The dates passed in then
   * carry only the day, and `startTimeValue` / `endTimeValue` the stored time.
   */
  onStartMomentChange?: ((moment: PickedEntryMoment | undefined) => void) | undefined;
  onEndMomentChange?: ((moment: PickedEntryMoment | undefined) => void) | undefined;
  /** Parts mode: the stored `HH:MM` shown in the time box (the default text when unset). */
  startTimeValue?: string | undefined;
  endTimeValue?: string | undefined;
  startLabel?: string | undefined;
  endLabel?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
  disabled?: boolean | undefined;
  showTime?: boolean | undefined;
  /**
   * A first click of a new range normally clears the old end date until the second
   * click. Set this where the end date is required (Edit Show) so it is never blank.
   */
  keepEndWhilePicking?: boolean | undefined;
  startDefaultTime?: string | undefined;
  endDefaultTime?: string | undefined;
  minDate?: Date | undefined;
  /** id on the trigger button so a sibling <label htmlFor> connects for a11y. */
  id?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
}

/** The time text a side shows: the stored `HH:MM` in parts mode, else the date's own clock. */
function sideTimeText(
  date: Date | undefined,
  timeValue: string | undefined,
  partsMode: boolean,
  fallback: string
): string {
  if (partsMode) {
    const minutes = parseStoredClockTime(timeValue);
    return minutes === null ? fallback : formatClockTime(minutes);
  }
  return date ? format(date, 'h:mm a') : fallback;
}

/** True when the typed time already reads as `shown`, so the echo must not rewrite the digits. */
function showsTime(timeStr: string, shown: string): boolean {
  return parseStoredClockTime(timeStr) === parseStoredClockTime(shown);
}

function applyTime(date: Date, timeStr: string): Date {
  const d = new Date(date);
  const minutes = parseStoredClockTime(timeStr);
  if (minutes !== null) {
    d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  }
  return d;
}

/** `date` carrying a resolved draft `time`, or undefined when nothing would change. */
function changedTime(date: Date | undefined, time: string): Date | undefined {
  if (!date || parseStoredClockTime(time) === null) return undefined;
  const next = applyTime(date, time);
  return next.getTime() === date.getTime() ? undefined : next;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onStartMomentChange,
  onEndMomentChange,
  startTimeValue,
  endTimeValue,
  startLabel = 'Start',
  endLabel = 'End',
  placeholder = 'Select date range',
  className,
  disabled = false,
  showTime = true,
  keepEndWhilePicking = false,
  startDefaultTime = '8:00 AM',
  endDefaultTime = '5:00 PM',
  minDate,
  id,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}) => {
  const startTimeId = id ? `${id}-start-time` : undefined;
  const endTimeId = id ? `${id}-end-time` : undefined;
  const partsMode = onStartMomentChange !== undefined || onEndMomentChange !== undefined;
  const shownStart = sideTimeText(startDate, startTimeValue, partsMode, startDefaultTime);
  const shownEnd = sideTimeText(endDate, endTimeValue, partsMode, endDefaultTime);
  const [open, setOpen] = useState(false);
  const [startTime, setStartTime] = useState(shownStart);
  const [endTime, setEndTime] = useState(shownEnd);
  const [draftRange, setDraftRange] = useState<DateRange | undefined>({
    from: startDate,
    to: endDate,
  });

  // Sync time displays when props change
  const startKey = `${startDate?.getTime() || 0}|${startTimeValue ?? ''}`;
  const endKey = `${endDate?.getTime() || 0}|${endTimeValue ?? ''}`;
  const [prevStartKey, setPrevStartKey] = useState(startKey);
  const [prevEndKey, setPrevEndKey] = useState(endKey);
  if (startKey !== prevStartKey) {
    setPrevStartKey(startKey);
    // A typed time that is not yet a time (MYK9-1571) stays as typed when the date changes.
    if (startDate && !showsTime(startTime, shownStart) && !isUnresolvedClockTime(startTime)) {
      setStartTime(shownStart);
    }
    setDraftRange(current => ({ from: startDate, to: current?.to }));
  }
  if (endKey !== prevEndKey) {
    setPrevEndKey(endKey);
    if (endDate && !showsTime(endTime, shownEnd) && !isUnresolvedClockTime(endTime)) {
      setEndTime(shownEnd);
    }
    setDraftRange(current => ({ from: current?.from, to: endDate }));
  }

  // Each side reaches the parent as a Date (time applied) and, in parts mode, as the picked day
  // and time text; a cleared side as undefined.
  const emitStart = useCallback(
    (day: Date | undefined, text: string) => {
      onStartDateChange?.(day ? applyTime(day, text) : undefined);
      onStartMomentChange?.(day ? pickedMoment(day, text, shownStart) : undefined);
    },
    [onStartDateChange, onStartMomentChange, shownStart]
  );
  const emitEnd = useCallback(
    (day: Date | undefined, text: string) => {
      onEndDateChange?.(day ? applyTime(day, text) : undefined);
      onEndMomentChange?.(day ? pickedMoment(day, text, shownEnd) : undefined);
    },
    [onEndDateChange, onEndMomentChange, shownEnd]
  );

  const handleRangeSelect = useCallback(
    (range: DateRange | undefined) => {
      if (!range) {
        return;
      }
      setDraftRange({
        from: range.from && !partsMode ? applyTime(range.from, startTime) : range.from,
        to: range.to && !partsMode ? applyTime(range.to, endTime) : range.to,
      });
      if (range.from) {
        emitStart(range.from, startTime);
      }
      if (range.to) {
        emitEnd(range.to, endTime);
      } else if (range.from && !range.to && !keepEndWhilePicking) {
        emitEnd(undefined, endTime);
      }
    },
    [emitStart, emitEnd, partsMode, startTime, endTime, keepEndWhilePicking]
  );

  // Time edits stay local drafts until Done, so dismissing mid-edit leaves the parent's times alone.
  const commitTimes = () => {
    if (!showTime) return;
    if (partsMode) {
      if (startDate && !showsTime(startTime, shownStart)) emitStart(startDate, startTime);
      if (endDate && !showsTime(endTime, shownEnd)) emitEnd(endDate, endTime);
      return;
    }
    const nextStart = changedTime(startDate, startTime);
    if (nextStart) onStartDateChange?.(nextStart);
    const nextEnd = changedTime(endDate, endTime);
    if (nextEnd) onEndDateChange?.(nextEnd);
  };

  const handleDone = () => {
    commitTimes();
    setOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && open) {
      // Dismissed without Done: drop the drafts and show the parent's times again.
      setStartTime(shownStart);
      setEndTime(shownEnd);
    }
    setOpen(next);
  };

  // A typed time that is not yet a time keeps the dates' old time, so Done waits for it.
  const timesUnresolved =
    showTime && (isUnresolvedClockTime(startTime) || isUnresolvedClockTime(endTime));

  const formatDisplay = () => {
    if (!startDate && !endDate) return '';
    const parts: string[] = [];
    if (startDate) {
      const dateStr = format(startDate, 'MMM d, yyyy');
      parts.push(showTime ? `${dateStr} at ${shownStart}` : dateStr);
    }
    parts.push('→');
    if (endDate) {
      const dateStr = format(endDate, 'MMM d, yyyy');
      parts.push(showTime ? `${dateStr} at ${shownEnd}` : dateStr);
    } else {
      parts.push('...');
    }
    return parts.join(' ');
  };

  const displayText = formatDisplay();
  const calendarDefaultMonth = draftRange?.from ?? startDate ?? minDate;

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    emitStart(undefined, startDefaultTime);
    emitEnd(undefined, endDefaultTime);
    setStartTime(startDefaultTime);
    setEndTime(endDefaultTime);
    setDraftRange(undefined);
  };

  return (
    <>
      <div className="relative w-full">
        <Button
          {...(id !== undefined && { id })}
          {...(ariaInvalid !== undefined && { 'aria-invalid': ariaInvalid })}
          {...(ariaDescribedBy !== undefined && { 'aria-describedby': ariaDescribedBy })}
          variant="outline"
          className={cn(
            'w-full justify-start text-left font-normal aria-invalid:border-destructive',
            !displayText && 'text-muted-foreground',
            displayText && 'pr-8',
            className
          )}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
          {displayText || placeholder}
        </Button>
        {displayText && !disabled && (
          <button
            type="button"
            aria-label="Clear dates"
            onClick={handleClear}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl bg-popover p-0 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)]">
          <DialogHeader className="shrink-0 border-b px-4 pb-3 pt-4 text-left sm:px-6 sm:pt-5">
            <DialogTitle className="pr-8 text-lg">Choose a date range</DialogTitle>
          </DialogHeader>
          <div
            data-testid="date-range-picker-scroll-body"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
          >
            <DialogDescription className="max-w-2xl">
              Click the first date, then the last date. For one day, click it once. Both dates can
              be in the same calendar; the second calendar just shows the next month.
            </DialogDescription>
            <div
              role="group"
              aria-label="Date range key"
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground"
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-4 w-4 rounded-full bg-primary ring-2 ring-primary/30"
                />
                Start
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-4 w-4 rounded-full bg-secondary ring-2 ring-secondary/60"
                />
                End
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-4 w-4 rounded-sm bg-accent" />
                Dates in between
              </span>
            </div>

            <Calendar
              mode="range"
              selected={draftRange}
              {...(calendarDefaultMonth ? { defaultMonth: calendarDefaultMonth } : {})}
              onSelect={handleRangeSelect}
              disabled={date => (minDate && date < minDate) || false}
              numberOfMonths={2}
              classNames={{
                range_start:
                  'range_start day-range-start [&>button]:font-semibold [&>button]:ring-2 [&>button]:ring-primary [&>button]:ring-offset-1',
                range_end:
                  'range_end day-range-end [&>button]:font-semibold [&>button]:ring-2 [&>button]:ring-secondary [&>button]:ring-offset-1',
              }}
            />

            {showTime && (
              <DateRangeTimeFields
                startLabel={startLabel}
                endLabel={endLabel}
                startTime={startTime}
                endTime={endTime}
                startTimeId={startTimeId}
                endTimeId={endTimeId}
                onStartTimeChange={setStartTime}
                onEndTimeChange={setEndTime}
              />
            )}
          </div>

          <DialogFooter
            data-testid="date-range-picker-footer"
            className="shrink-0 border-t px-4 py-3 sm:px-6"
          >
            <Button size="sm" disabled={timesUnresolved} onClick={handleDone}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
