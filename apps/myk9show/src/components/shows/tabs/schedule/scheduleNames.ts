/**
 * What the schedule calls each class and trial, from the helpers the wizard and Check-in Desk use,
 * so two classes or two trials that differ never read the same (MYK9-489, MYK9-842).
 */
import { buildTrialRingResolver } from '@/components/entries/management/checkInDesk/trialRingLabel';
import { buildTrialDisambiguators } from '@/features/_shared/classLabel';
import { shouldShowSection } from '@/components/classes/ClassDetailsMain.helpers';
import { buildFullClassLabel } from '@/features/_shared/classLabel';
import type { ClassInfo } from '../classInfo';

export interface ScheduleNames {
  /** "Novice A", plus the stored name's extra words where the trial has two of them. */
  level: (cls: ClassInfo) => string;
  trial: (cls: ClassInfo) => string;
  /** Just the extra words, for the export's own Level column. */
  extra: (cls: ClassInfo) => string;
}

/** `classes` is the whole show's: a clash does not go away because one of the pair is filtered. */
export function scheduleNames(classes: readonly ClassInfo[]): ScheduleNames {
  const identity = (cls: ClassInfo) => ({
    name: cls.className ?? cls.name,
    element: cls.element,
    level: cls.level,
    section: cls.section,
    trialId: cls.trialId,
  });
  const extras = buildTrialDisambiguators(
    classes.map(identity),
    new Set(classes.map(c => c.trialId))
  );
  const trialOf = buildTrialRingResolver(classes);
  const extra = (cls: ClassInfo) => extras.get(cls.trialId)?.(identity(cls)) ?? '';
  return {
    extra,
    level: cls => {
      const label = buildFullClassLabel(
        { level: cls.level, section: shouldShowSection(cls) ? cls.section : '' },
        '',
        cls.level
      );
      return [label, extra(cls)].filter(Boolean).join(' ');
    },
    trial: cls => trialOf(cls) ?? 'Trial',
  };
}
