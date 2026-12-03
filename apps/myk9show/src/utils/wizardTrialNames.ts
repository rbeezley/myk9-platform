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

interface WizardLabelFields {
  name?: string | undefined;
  trialNumber?: string | undefined;
  trialDate?: string | undefined;
}

/**
 * MYK9-2706: what an edit writes for `name` and `trial_number`. While both still hold the
 * wizard's day label, a rename carries the number with it, and a move to another weekday
 * re-labels both for that weekday. Anything else (a registry number, a custom name, a number
 * set in the same save) passes through untouched.
 */
export function followWizardLabel(
  current: WizardLabelFields,
  updates: WizardLabelFields,
  /** Names and numbers of the show's other trials, so a re-label never duplicates one. */
  takenLabels: ReadonlySet<string | undefined> = new Set()
): { name: string | undefined; trialNumber: string | undefined } {
  const passthrough = { name: updates.name, trialNumber: updates.trialNumber };
  const numberUntouched =
    updates.trialNumber === undefined || updates.trialNumber === current.trialNumber;
  if (!numberUntouched || !isWizardTrialNumber(current)) return passthrough;

  if (updates.name !== undefined && updates.name !== current.name) {
    return { name: updates.name, trialNumber: updates.name };
  }
  const nameKept = updates.name === undefined || updates.name === current.name;
  // Only a real move: the panel resends the unchanged date on every save, and that must not
  // undo a name the secretary set on purpose.
  const movedDay =
    updates.trialDate !== undefined &&
    !!current.trialDate &&
    getTrialLocalDay(updates.trialDate) !== getTrialLocalDay(current.trialDate);
  const parts = current.name ? /^\w+ Trial (\d+)$/.exec(current.name) : null;
  if (nameKept && movedDay && updates.trialDate && parts) {
    const day = parseLocalDateString(getTrialLocalDay(updates.trialDate));
    if (day) {
      const dayName = format(day, 'EEEE');
      let ordinal = Number(parts[1]);
      let relabeled = `${dayName} Trial ${ordinal}`;
      // Never give two trials the same label: take the next free ordinal on the new day.
      while (relabeled !== current.name && takenLabels.has(relabeled)) {
        ordinal += 1;
        relabeled = `${dayName} Trial ${ordinal}`;
      }
      if (relabeled !== current.name) return { name: relabeled, trialNumber: relabeled };
    }
  }
  return passthrough;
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
