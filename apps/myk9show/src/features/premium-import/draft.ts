/** MYK9-3040: put a built import into the wizard draft, and take it out again. */
import { useWizardStore, type WizardState } from '@/store/wizardStore';
import type { BuiltImport } from './buildImport';
import type { PremiumStep } from './types';

type Trial = WizardState['trials'][number];

export function applyImport(built: BuiltImport): void {
  const { organization, ...show } = built.show;
  // Through the store action so trials already on screen are retyped with the organization.
  if (organization) useWizardStore.getState().updateShowData({ organization });
  useWizardStore.setState(state => ({
    show: { ...state.show, ...show },
    judgeDetails: { ...state.judgeDetails, ...built.judgeDetails },
    // The premium brings its own trials, so none are added for the show's days.
    ...(built.trials ? { trials: built.trials, seededTrialIds: [] } : {}),
    ...(show.name ? { suggestedShowName: null } : {}),
    premiumImport: built.record,
    isDirty: true,
  }));
}

export function confirmPremiumStep(step: PremiumStep): void {
  useWizardStore.setState(state =>
    state.premiumImport
      ? {
          premiumImport: {
            ...state.premiumImport,
            confirmed: [...new Set([...state.premiumImport.confirmed, step])],
          },
        }
      : state
  );
}

/** What she can change on purpose. Judges and dates also move on their own (one-judge fill, realignment). */
const deliberate = ({ classes, trialDate: _date, judgePicks: _picks, ...trial }: Trial) =>
  JSON.stringify({ ...trial, classes: classes.map(({ judgeId: _judge, ...cls }) => cls) });

function isAsImported(trial: Trial, snapshot: string | undefined, showHasDates: boolean): boolean {
  if (!snapshot) return false;
  const imported = JSON.parse(snapshot) as Trial;
  // With no show dates nothing realigns, so a different trial date is one she typed.
  if (!showHasDates && trial.trialDate !== imported.trialDate) return false;
  return deliberate(trial) === deliberate(imported);
}

/** Clears what came from the PDF and keeps what she typed or changed. */
export function removeImport(): void {
  const { premiumImport: record, show, trials, removeJudgeFromShow } = useWizardStore.getState();
  if (!record) return;

  // Before the judges go: removing one rewrites the trials it is compared against.
  const kept = trials.filter(
    trial => !isAsImported(trial, record.trialSnapshots[trial.id], show.startDate !== '')
  );
  useWizardStore.setState({ trials: kept });
  for (const { judgeId, added } of record.judges) {
    if (judgeId && added) removeJudgeFromShow(judgeId);
  }

  const blank = {
    name: '',
    location: '',
    preEntryFee: 0,
    dayOfShowFee: 0,
    juniorHandlerFee: undefined,
    startDate: '',
    endDate: '',
    entryOpenDate: '',
    entryCloseDate: '',
  };
  const patch = Object.fromEntries(
    record.filled
      .filter(filled => show[filled.key] === filled.value)
      .map(filled => [filled.key, blank[filled.key]])
  );
  const restoreOrganization =
    show.organization !== record.previousOrganization &&
    !kept.some(trial => trial.classes.length > 0);
  useWizardStore.getState().updateShowData({
    ...patch,
    ...(restoreOrganization ? { organization: record.previousOrganization } : {}),
  });
  useWizardStore.setState({
    premiumImport: null,
    // With nothing left of hers the wizard may add its own trial days again.
    ...(kept.length === 0 ? { seededTrialIds: null } : {}),
  });
}
