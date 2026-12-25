import { WIZARD_STEP } from '@/store/wizardSteps';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
import { hasTrialTime, normalizeTimeOfDay } from '@/components/trials/trialDateTime';
/**
 * Builds the wizard draft from an existing show when the wizard is opened in an
 * edit mode (`add-trials` / `add-classes` / `edit-show`). Extracted from
 * ShowCreationWizardPage's initialization effect — pure transformation so the
 * page keeps only the orchestration (ref-guarding, loadDraft, officials
 * backfill).
 *
 * The return type is intentionally inferred: `WizardState` is not exported from
 * the store, but the inferred object is structurally a `Partial<WizardState>`,
 * which is exactly what `loadDraft` accepts at the call site.
 */
import type { Show } from '@/types/show-types';
import type { User } from '@/types/user-types';
import type { Trial } from '@/store/trialStore';
import type { SyncableClassData } from '@/store/classStore';
import type { EditMode } from './show-creation-wizard-types';
import { getTrialTimezone } from '@/features/registries';
import { toWizardShowDay } from '@/utils/wizardTrialDates';
import { entryPick, entryPickDay, entryWindowFieldsOf } from '@/features/_shared/entryWindowPick';

interface BuildEditModeDraftArgs {
  editMode: EditMode;
  existingShow: Show;
  /** Trials already belonging to the show being edited. */
  showTrials: Trial[];
  /** All loaded classes (filtered per-trial inside). */
  existingClasses: SyncableClassData[];
  /** People directory, used to enrich judge contact details. */
  people: User[];
}

export function buildEditModeDraft({
  editMode,
  existingShow,
  showTrials,
  existingClasses,
  people,
}: BuildEditModeDraftArgs) {
  // In add-trials mode, don't load existing trials — start fresh.
  // Existing trials should be edited via Edit Trial on the trial detail page.
  const wizardTrials =
    editMode.mode === 'add-trials'
      ? []
      : showTrials.map(trial => {
          const trialClasses = existingClasses.filter(c => c.trialId === trial.id);

          const wizardClasses = trialClasses.map(classData => {
            let judgeId = '';
            if (!isUnsetJudgeName(classData.judge)) {
              const matchingJudge = existingShow.assignedJudges?.find(
                j => j.judgeName === classData.judge
              );
              if (matchingJudge) {
                judgeId = matchingJudge.judgeId;
              }
            }

            return {
              templateId: classData.templateId || '',
              customizations: {
                className: classData.className,
                element: classData.element,
                level: classData.level,
                section: classData.section,
                fieldOverrides: {},
              },
              judgeId: judgeId,
            };
          });

          return {
            id: trial.id,
            nameOverride: trial.type || trial.name || 'Trial',
            trialDate: trial.trialDate,
            ...(trial.plannedStartTime && hasTrialTime(trial.plannedStartTime)
              ? { startTimeDraft: normalizeTimeOfDay(trial.plannedStartTime) }
              : {}),
            eventNumber: trial.eventNumber || '',
            trialType: trial.trialType || undefined,
            classes: wizardClasses,
          };
        });

  // Build judge details from show's assigned judges
  const showJudges = existingShow.assignedJudges || [];
  const judgeDetailsMap: Record<
    string,
    {
      name: string;
      email: string;
      phone: string;
      certifications: string[];
      notes: string;
    }
  > = {};
  showJudges.forEach(judge => {
    const personInfo = people.find(p => p.id === judge.judgeId);

    judgeDetailsMap[judge.judgeId] = {
      name: personInfo ? `${personInfo.firstName} ${personInfo.lastName}` : judge.judgeName,
      email: personInfo?.email || '',
      phone: personInfo?.phone || '',
      certifications: personInfo?.judgeQualifications?.map(q => q.organization) || [],
      notes: '',
    };
  });

  // MYK9-2679: the entry window as stored, the day and the `HH:MM` time apart, so the picker
  // shows the saved times. The save writes only the fields that differ from it.
  const entryWindow = {
    entryOpenDate: entryPickDay(existingShow.entryOpenDate) ?? '',
    entryCloseDate: entryPickDay(existingShow.entryCloseDate) ?? '',
    entryOpenTime: entryPick(existingShow.entryOpenDate, existingShow.entryOpenTime, 'open')?.time,
    entryCloseTime: entryPick(existingShow.entryCloseDate, existingShow.entryCloseTime, 'close')
      ?.time,
  };
  const openStep: number =
    editMode.mode === 'add-trials'
      ? WIZARD_STEP.TRIALS
      : editMode.mode === 'add-classes'
        ? WIZARD_STEP.CLASSES
        : WIZARD_STEP.BASICS;

  return {
    show: {
      name: existingShow.name,
      organization: existingShow.organization as 'AKC' | 'UKC' | 'Other',
      // MYK9-2284: stored as midnight UTC; the wizard reads local days.
      startDate: toWizardShowDay(existingShow.startDate),
      endDate: toWizardShowDay(existingShow.endDate),
      location: existingShow.location,
      latitude: existingShow.latitude ?? null,
      longitude: existingShow.longitude ?? null,
      clubId: existingShow.clubId,
      ...entryWindow,
      preEntryFee: parseFloat(existingShow.preEntryFee) || 0,
      dayOfShowFee: parseFloat(existingShow.dayOfShowFee || '0') || 0,
      startingArmbandNumber: existingShow.startingArmbandNumber ?? 100,
      acceptCheckPayments: existingShow.acceptCheckPayments ?? false,
      acceptCashPayments: existingShow.acceptCashPayments ?? false,
      // MYK9-979: display only. The edit-mode save never writes this field
      // (it is changed on the show edit panel), and unknown stays unknown.
      ...(existingShow.onlineEntriesEnabled !== undefined
        ? { onlineEntriesEnabled: existingShow.onlineEntriesEnabled }
        : {}),
      // MYK9-831: `loadDraft` REPLACES the whole `show` object (shallow merge at
      // the top level), so a wizard opened over an existing show that omits
      // this field wipes out whatever the wizard already held and every trial
      // added afterward — even in add-trials mode, which starts with
      // `wizardTrials: []` above — took the *editor's* browser zone instead of
      // the show's own established one. Carry it from the show's own trials,
      // the same source `getTrialTimezone` reads server-side.
      timezone: getTrialTimezone(showTrials[0]),
      officials: {
        secretary: [] as string[],
        chairman: [] as string[],
        steward: [] as string[],
      },
      judgeIds: showJudges.map(j => j.judgeId),
    },
    trials: wizardTrials,
    judgeDetails: judgeDetailsMap,
    // The judge list this draft starts from: the save writes the difference
    // from it, never a replace (MYK9-772).
    editBaselineJudgeIds: showJudges.map(j => j.judgeId),
    // The entry window this draft starts from (MYK9-2679), for the same reason.
    editBaselineEntryWindow: entryWindowFieldsOf(entryWindow),
    // Filled with the officials read; the previous show's must not carry over.
    editBaselineOfficials: null,
    currentStep: openStep,
    // An existing show's own steps are done: every step before the one the mode opens on.
    completedSteps: Array.from({ length: openStep }, (_, step) => step),
  };
}
