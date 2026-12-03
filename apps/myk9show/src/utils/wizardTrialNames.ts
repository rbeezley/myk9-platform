import { format } from 'date-fns';
import { formatDateLocal, parseLocalDateString } from '@/utils/dateLocal';

export interface TrialNameSource {
  id?: string | undefined;
  trialDate: string;
  name?: string | undefined;
  nameOverride?: string | undefined;
}

export interface WizardTrialView {
  /** Effective draft labels keyed by stable wizard trial id. */
  effectiveNamesByTrialId: ReadonlyMap<string, string>;
  /** Persisted trials already belonging to this show. */
  persistedTrialCount: number;
  /** True when this show has persisted trials or the wizard already has drafts. */
  hasAnyTrials: boolean;
}

/** Resolve a trial's calendar day without shifting date-only/local wall times. */
export function getTrialLocalDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const explicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  if (!explicitZone && /^\d{4}-\d{2}-\d{2}T/.test(value)) return value.slice(0, 10);

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : formatDateLocal(parsed);
}

/**
 * Return the explicit/persisted name when present, otherwise derive the default
 * from same-day persisted trials and the preceding same-day drafts.
 */
export function getEffectiveTrialName(
  trial: TrialNameSource,
  persistedTrials: readonly TrialNameSource[],
  draftTrials: readonly TrialNameSource[]
): string {
  if (trial.nameOverride !== undefined) return trial.nameOverride;
  if (trial.name !== undefined) return trial.name;

  const day = getTrialLocalDay(trial.trialDate);
  const trialDate = parseLocalDateString(day);
  const dayName = trialDate ? format(trialDate, 'EEEE') : 'Trial';
  const persistedCount = persistedTrials.filter(
    candidate => getTrialLocalDay(candidate.trialDate) === day
  ).length;
  const trialIndex = draftTrials.findIndex(candidate => candidate.id === trial.id);
  const precedingDraftCount = draftTrials
    .slice(0, trialIndex < 0 ? 0 : trialIndex)
    .filter(candidate => getTrialLocalDay(candidate.trialDate) === day).length;

  return `${dayName} Trial ${persistedCount + precedingDraftCount + 1}`;
}

/** "Sunday Trial 2": the shape `getEffectiveTrialName` generates, a weekday then a count. */
const WIZARD_TRIAL_LABEL = /^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) Trial \d+$/;

/**
 * MYK9-2706: the wizard stores its day label in both `name` and `trial_number`. True when
 * `trialNumber` is still exactly that label for this trial (equal to its name and wizard-shaped),
 * so a registry number ("1", an AKC number) or a hand-typed one is never mistaken for it.
 */
export function isWizardTrialNumber(
  trial: Pick<TrialNameSource, 'name'> & { trialNumber?: string | undefined }
): boolean {
  const number = trial.trialNumber?.trim();
  return !!number && number === trial.name?.trim() && WIZARD_TRIAL_LABEL.test(number);
}

/**
 * MYK9-2706: the `trial_number` an edit writes. While the number is still the wizard's day
 * label, a rename carries it along; anything else (a registry number, a number set in the same
 * save, a save that does not rename) passes `updates.trialNumber` through untouched. A date move
 * alone never relabels: the secretary renames the trial.
 */
export function followWizardTrialNumber(
  current: { name?: string | undefined; trialNumber?: string | undefined },
  updates: { name?: string | undefined; trialNumber?: string | undefined }
): string | undefined {
  const numberUntouched =
    updates.trialNumber === undefined || updates.trialNumber === current.trialNumber;
  const renamed = updates.name !== undefined && updates.name !== current.name;
  return renamed && numberUntouched && isWizardTrialNumber(current)
    ? updates.name
    : updates.trialNumber;
}

export function getEffectiveTrialNames(
  draftTrials: readonly TrialNameSource[],
  persistedTrials: readonly TrialNameSource[] = []
): string[] {
  return draftTrials.map(trial => getEffectiveTrialName(trial, persistedTrials, draftTrials));
}

/** Build the single naming/copy snapshot consumed by every wizard surface. */
export function createWizardTrialView(
  draftTrials: readonly (TrialNameSource & { id: string })[],
  persistedTrials: readonly TrialNameSource[]
): WizardTrialView {
  const effectiveNames = getEffectiveTrialNames(draftTrials, persistedTrials);

  return {
    effectiveNamesByTrialId: new Map(
      draftTrials.map((trial, index) => [trial.id, effectiveNames[index] ?? ''])
    ),
    persistedTrialCount: persistedTrials.length,
    hasAnyTrials: persistedTrials.length > 0 || draftTrials.length > 0,
  };
}
