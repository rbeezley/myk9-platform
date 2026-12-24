/**
 * The words of one schedule row. The row, the search and the CSV export all read them here, so what
 * a viewer can see is what they can search for and what they download (MYK9-3463).
 */
import { getStatusDescriptor } from '@/components/status';
import {
  isUnsetJudgeName,
  judgeLine,
  UNSET_JUDGE_SHORT_LABEL,
  UNSET_JUDGE_STORED_TEXT,
} from '@/utils/classJudgeDisplay';
import { pastClassStatusLabel } from '@/utils/pastClassStatus';
import { formatRingLabel } from '@/utils/ringLabel';
import { classTrialLabel, type ClassInfo } from '../classInfo';
import type { ScheduleNames } from './scheduleNames';

/** The words for a class's status, past days included (MYK9-3464). */
export function scheduleStatusText(cls: ClassInfo): string {
  return pastClassStatusLabel(cls) ?? getStatusDescriptor('class', cls.status).label;
}

export function entriesText(cls: ClassInfo): string {
  if (cls.entryCount == null) return 'Entries unavailable';
  return `${cls.entryCount} ${cls.entryCount === 1 ? 'entry' : 'entries'}`;
}

/** Everything a class's row and the headings above it say, plus the stored names behind them. */
export function classSearchText(cls: ClassInfo, names: ScheduleNames): string {
  return [
    cls.element,
    names.level(cls),
    cls.section,
    cls.className,
    cls.name,
    names.trial(cls),
    classTrialLabel(cls),
    cls.time,
    scheduleStatusText(cls),
    entriesText(cls),
    cls.userHasEntry ? 'My entry' : '',
    formatRingLabel(cls.ring),
    // "Judge Pat Donovan" or "Judge to be announced". An unset judge is also found by the short
    // label other lists use and by TBD, which is how it is stored.
    judgeLine(isUnsetJudgeName(cls.judgeName) ? null : cls.judgeName),
    isUnsetJudgeName(cls.judgeName) ? `${UNSET_JUDGE_SHORT_LABEL} ${UNSET_JUDGE_STORED_TEXT}` : '',
  ]
    .join(' ')
    .toLowerCase();
}
