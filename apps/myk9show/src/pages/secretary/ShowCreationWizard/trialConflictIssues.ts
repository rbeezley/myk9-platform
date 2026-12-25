/**
 * MYK9-3516: what a wizard trial must not share with another trial, or fall outside of.
 * One list: the Trials step's field messages, Next and Review all read it.
 */
import { toLocalDateOnly } from '@/utils/date-format';
import { getTrialLocalDay, type WizardTrialView } from '@/utils/wizardTrialNames';

export interface TrialConflict {
  trialId: string;
  field: 'name' | 'eventNumber' | 'dateTime';
  message: string;
}

interface ConflictShow {
  organization?: string | undefined;
  startDate?: string | undefined;
  endDate?: string | undefined;
}

export function getTrialConflicts(
  trials: readonly {
    id: string;
    trialDate?: string | undefined;
    eventNumber?: string | undefined;
  }[],
  trialView: WizardTrialView,
  show: ConflictShow
): TrialConflict[] {
  const conflicts: TrialConflict[] = [];
  const start = show.startDate ? toLocalDateOnly(show.startDate) : '';
  const end = show.endDate ? toLocalDateOnly(show.endDate) : '';
  // UKC has no event number field (MYK9-1086), so a leftover value there cannot block.
  const checkEvents = show.organization !== 'UKC';

  // The show's saved trials take their names and numbers first; the later trial is flagged.
  const saved = trialView.persistedTrials ?? [];
  const names = new Set(saved.map(trial => (trial.name ?? '').trim().toLowerCase()));
  const events = new Set(saved.map(trial => (trial.eventNumber ?? '').trim()));

  for (const trial of trials) {
    const add = (field: TrialConflict['field'], message: string) =>
      conflicts.push({ trialId: trial.id, field, message });

    const name = (trialView.effectiveNamesByTrialId.get(trial.id) ?? '').trim().toLowerCase();
    if (name) {
      if (names.has(name)) add('name', 'Trial names must be unique');
      names.add(name);
    }

    const event = checkEvents ? (trial.eventNumber ?? '').trim() : '';
    if (event) {
      if (events.has(event)) add('eventNumber', 'Event numbers must be unique');
      events.add(event);
    }

    const day = trial.trialDate ? getTrialLocalDay(trial.trialDate) : '';
    if (day && start && end && (day < start || day > end)) {
      add('dateTime', 'Trial date must be within show dates');
    }
  }

  return conflicts;
}
