import React from 'react';
import { ShowDatesFields } from '@/components/shows/ShowDatesFields';
import type { ShowDraft } from '@/store/wizardStore';
import { SectionHeading } from './SectionHeading';
import { ENTRY_WINDOW_CLOSES_BEFORE_OPEN } from '@/features/_shared/entryWindowMoment';

interface DatesEntrySectionProps {
  show: ShowDraft;
  dateRangeValid: boolean;
  entryDatesValid: boolean;
  onUpdate: (patch: Partial<ShowDraft>) => void;
}

/* ------------------------------------------------------------------ */
/*  Dates & Entry — when the show runs and when entries are accepted.  */
/*  The same ShowDatesFields control Edit Show renders (MYK9-931).     */
/* ------------------------------------------------------------------ */

export const DatesEntrySection: React.FC<DatesEntrySectionProps> = ({
  show,
  dateRangeValid,
  entryDatesValid,
  onUpdate,
}) => (
  <div>
    <SectionHeading>Dates &amp; Entry</SectionHeading>
    <ShowDatesFields
      startDate={show.startDate ? new Date(show.startDate) : undefined}
      endDate={show.endDate ? new Date(show.endDate) : undefined}
      entryOpenDay={show.entryOpenDate}
      entryOpenTime={show.entryOpenTime}
      entryCloseDay={show.entryCloseDate}
      entryCloseTime={show.entryCloseTime}
      onStartDateChange={date => onUpdate({ startDate: date?.toISOString() || '' })}
      onEndDateChange={date => onUpdate({ endDate: date?.toISOString() || '' })}
      onEntryOpenChange={moment =>
        onUpdate({ entryOpenDate: moment?.day ?? '', entryOpenTime: moment?.time })
      }
      onEntryCloseChange={moment =>
        onUpdate({ entryCloseDate: moment?.day ?? '', entryCloseTime: moment?.time })
      }
      datesError={dateRangeValid ? undefined : 'Start date must be before end date'}
      entryError={entryDatesValid ? undefined : ENTRY_WINDOW_CLOSES_BEFORE_OPEN}
    />
  </div>
);
