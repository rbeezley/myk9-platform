/**
 * What the schedule calls each class and trial, from the helpers the wizard and Check-in Desk use,
 * so two classes or two trials that differ never read the same (MYK9-489, MYK9-842).
 */
import { buildTrialRingResolver } from '@/components/entries/management/checkInDesk/trialRingLabel';
import { shouldShowSection } from '@/components/classes/ClassDetailsMain.helpers';
import { buildFullClassLabel, buildTrialDisambiguators } from '@/features/_shared/classLabel';
import type { RegistryId } from '@/features/registries';
import type { ClassInfo } from '../classInfo';

/** Each trial's registry: its level ladder and whether its levels split into sections. */
export type RegistryOf = (trialId: string) => RegistryId;

export const akcRegistry: RegistryOf = () => 'AKC';

export interface ScheduleNames {
  registryOf: RegistryOf;
  /** "Novice A", plus the stored name's extra words where the trial has two of them. */
  level: (cls: ClassInfo) => string;
  trial: (cls: ClassInfo) => string;
  /** Just the extra words, for the export's own Level column. */
  extra: (cls: ClassInfo) => string;
}

/** `classes` is the whole show's: a clash does not go away because one of the pair is filtered. */
export function scheduleNames(
  classes: readonly ClassInfo[],
  registryOf: RegistryOf = akcRegistry
): ScheduleNames {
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
  // AKC splits only Novice into sections; UKC splits every level.
  const section = (cls: ClassInfo) =>
    registryOf(cls.trialId) !== 'AKC' || shouldShowSection(cls) ? cls.section : '';
  return {
    registryOf,
    extra,
    level: cls => {
      const label = buildFullClassLabel({ level: cls.level, section: section(cls) }, '', cls.level);
      return [label, extra(cls)].filter(Boolean).join(' ');
    },
    trial: cls => trialOf(cls) ?? 'Trial',
  };
}
