/**
 * Pure cascade + status helpers for the self check-in OverrideTree.
 *
 *   checkin = class.selfCheckin ?? trial.selfCheckin ?? show.selfCheckin
 *
 * Results visibility used to be a second facet here; since MYK9-2709 every show follows one
 * rule (results show once the class is posted), so there is nothing left to override.
 */

import type {
  ShowSettings,
  TrialOverrideEntry,
  ClassOverrideEntry,
} from '@/hooks/queries/useShowSettingsDatabase';

/** Where the effective value comes from. */
export type InheritSource = 'show' | 'trial' | 'class';

export interface CheckinFacet {
  hasOverride: boolean;
  /** Effective on/off after the full cascade — the Switch `checked` value. */
  effective: boolean;
  source: InheritSource;
  label: string;
}

/**
 * Label relative to the row's OWN level: `source === ownLevel` means an explicit override here;
 * otherwise the value is inherited from `source` (a parent).
 */
function checkinLabel(ownLevel: InheritSource, source: InheritSource): string {
  if (source === ownLevel) return 'Override active';
  if (source === 'show') return 'Same as the show setting';
  return 'Same as the trial setting';
}

export function resolveTrialCheckin(
  settings: ShowSettings,
  override?: TrialOverrideEntry
): CheckinFacet {
  const trialCheckin = override?.selfCheckinEnabled ?? null;
  const hasOverride = trialCheckin !== null;
  const source: InheritSource = hasOverride ? 'trial' : 'show';
  return {
    hasOverride,
    effective: trialCheckin ?? settings.selfCheckinEnabled,
    source,
    label: checkinLabel('trial', source),
  };
}

export function resolveClassCheckin(
  settings: ShowSettings,
  classOverride: ClassOverrideEntry | undefined,
  trialOverride: TrialOverrideEntry | undefined
): CheckinFacet {
  const classCheckin = classOverride?.selfCheckinEnabled ?? null;
  const trialCheckin = trialOverride?.selfCheckinEnabled ?? null;
  const source: InheritSource =
    classCheckin !== null ? 'class' : trialCheckin !== null ? 'trial' : 'show';
  return {
    hasOverride: classCheckin !== null,
    effective: classCheckin ?? trialCheckin ?? settings.selfCheckinEnabled,
    source,
    label: checkinLabel('class', source),
  };
}

/** Count classes in a trial that carry an explicit check-in override. */
export function countOverriddenClasses(
  classIds: string[],
  classOverrides: ClassOverrideEntry[]
): number {
  const overridden = new Set(
    classOverrides.filter(o => o.selfCheckinEnabled !== null).map(o => o.classId)
  );
  return classIds.filter(id => overridden.has(id)).length;
}
