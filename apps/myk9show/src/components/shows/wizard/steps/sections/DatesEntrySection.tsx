import React from 'react';
import { ShowDatesFields } from '@/components/shows/ShowDatesFields';
import type { ShowDraft } from '@/store/wizardStore';
import { entryPick } from '@/features/_shared/entryWindowPick';
import { SectionHeading } from './SectionHeading';
import { PremiumDateSources } from '@/features/premium-import/PremiumFieldReview';

interface DatesEntrySectionProps {
  show: ShowDraft;
  dateRangeValid: boolean;
  entryDatesValid: boolean;
  onUpdate: (patch: Partial<ShowDraft>) => void;
  /** Basics asks for the show dates; Entries for the entry period (MYK9-3047). */
  part: 'show' | 'entry';
}

/* ------------------------------------------------------------------ */
/*  When the show runs (Basics) or when entries are accepted (Entries).*/
/*  The same ShowDatesFields control Edit Show renders (MYK9-931).     */
/* ------------------------------------------------------------------ */

export const DatesEntrySection: React.FC<DatesEntrySectionProps> = ({
  show,
  dateRangeValid,
  entryDatesValid,
  onUpdate,
  part,
}) => (
  <div>
    {part === 'entry' && <SectionHeading>Entry dates and fees</SectionHeading>}
    <ShowDatesFields
      part={part}
      startDate={show.startDate ? new Date(show.startDate) : undefined}
      endDate={show.endDate ? new Date(show.endDate) : undefined}
      entryOpen={entryPick(show.entryOpenDate, show.entryOpenTime, 'open')}
      entryClose={entryPick(show.entryCloseDate, show.entryCloseTime, 'close')}
      onStartDateChange={date => onUpdate({ startDate: date?.toISOString() || '' })}
      onEndDateChange={date => onUpdate({ endDate: date?.toISOString() || '' })}
      onEntryOpenChange={pick =>
        onUpdate({ entryOpenDate: pick?.day ?? '', entryOpenTime: pick?.time })
      }
      onEntryCloseChange={pick =>
        onUpdate({ entryCloseDate: pick?.day ?? '', entryCloseTime: pick?.time })
      }
      datesError={dateRangeValid ? undefined : 'Start date must be before end date'}
      entryError={entryDatesValid ? undefined : 'Entry open date must be before close date'}
    />
    <PremiumDateSources
      fields={part === 'entry' ? ['entryOpenDate', 'entryCloseDate'] : ['startDate', 'endDate']}
    />
  </div>
);
