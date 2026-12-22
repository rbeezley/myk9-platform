/** Assembles Field Guide presentation metadata around the canonical landing facts. */

import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { useMemo } from 'react';
import type { Trial } from '@/components/trials/types/trial.types';
import { useLandingShowData } from '@/features/_shared/landing/useLandingShowData';
import type { Show } from '@/types/show-types';
import type { FieldGuideJudge, FieldGuideLandingData, FieldGuideQuickRefCell } from './types';
import { formatDateInTimezone, formatDateRange } from './utils/dateFormat';
import { deriveShowCode } from './utils/showCode';
import { CANCELLED_COPY } from '@/features/_shared/landing/pendingEntryCopy';

function pad2(value: number | string): string {
  const number = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  return Number.isNaN(number) ? String(value) : number.toString().padStart(2, '0');
}

export function useFieldGuideLandingData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[]
): FieldGuideLandingData {
  const shared = useLandingShowData(show, currentTrial, allTrials);

  return useMemo(() => {
    // MYK9-2635: no club letters from the "the host club" fallback.
    const showCode = deriveShowCode(
      shared.clubKnown === false ? '' : shared.clubName,
      shared.showName,
      shared.trialStartDate
    );
    const judges: FieldGuideJudge[] = shared.judges.map(judge => {
      const trials = (judge.trialNumbers ?? []).map(n => pad2(n));
      return {
        id: judge.id,
        name: judge.name,
        trialsLabel: trials.length > 0 ? `TRIALS ${trials.join('·')}` : null,
        trials: judge.trials,
        elements: judge.elements,
        city: judge.city ?? null,
        elementPanel: null,
        bio: null,
      };
    });
    const quickRefCells: FieldGuideQuickRefCell[] = [
      {
        label: 'DATES',
        value:
          formatDateRange(shared.trialStartDate, shared.trialEndDate, shared.timezone) ||
          TO_BE_ANNOUNCED_LABEL,
      },
      {
        label: 'OPENS',
        value: shared.entryOpenDate
          ? (shared.entryWindow?.open?.monthDay ??
            formatDateInTimezone(shared.entryOpenDate, shared.timezone, 'monthDay'))
          : TO_BE_ANNOUNCED_LABEL,
      },
      {
        label: 'CLOSES',
        value:
          show?.status === 'cancelled'
            ? CANCELLED_COPY.nav
            : shared.entryCloseDate
              ? (shared.entryWindow?.close?.monthDay ??
                formatDateInTimezone(shared.entryCloseDate, shared.timezone, 'monthDay'))
              : TO_BE_ANNOUNCED_LABEL,
        emphasis: true,
      },
      {
        label: 'CONFIRM',
        value: shared.confirmationDate
          ? formatDateInTimezone(shared.confirmationDate, shared.timezone, 'monthDay')
          : TO_BE_ANNOUNCED_LABEL,
      },
      { label: 'CAP', value: formatEntryLimit(shared.entryLimit).toUpperCase() },
    ];
    const fees = shared.fees.map(fee => ({
      ...fee,
      label: fee.label.toUpperCase(),
      sub: fee.label === 'Day-of entry' ? 'PER DOG / DAY OF SHOW' : 'PER DOG / PER TRIAL',
    }));

    return {
      ...shared,
      showCode,
      showSubtitle: `FIELD GUIDE · ${showCode} · REV 01`,
      trialChairEmail: null,
      judges,
      quickRefCells,
      fees,
      officers: shared.clubOfficers ?? [],
      onTheDay: [],
    };
  }, [shared, show?.status]);
}
