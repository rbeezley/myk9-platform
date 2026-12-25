/**
 * Builds the wizard draft from an existing show when the wizard opens in an
 * edit mode, and backfills that show's officials.
 *
 * Extracted from ShowCreationWizardPage so the page keeps only layout and the
 * hook owns the two rules that are easy to get wrong:
 *
 *  1. Never initialize over unsaved work. The initialization key includes the
 *     trial ids and class count so trials and classes replicating in late still refresh the draft — but
 *     `loadDraft()` overwrites whatever the secretary has typed since, so a
 *     late arrival must not cost her an edit in progress.
 *  2. Report a failed officials read as UNKNOWN, not as "no officials". The
 *     draft starts with empty officials arrays, so a failed backfill left the
 *     wizard asserting the show had none — and validation then demanded a
 *     chairman and secretary that already existed.
 */
import { useEffect, useRef, useState } from 'react';
import { getShowOfficials } from '@/hooks/queries/useShowOfficials';
import { useWizardStore } from '@/store/wizardStore';
import type { Trial } from '@/store/trialStore';
import type { SyncableClassData } from '@/store/classStore';
import type { User } from '@/types/user-types';
import { buildEditModeDraft } from './buildEditModeDraft';
import type { EditMode } from './show-creation-wizard-types';
import type { EditModeResolution } from './editModeResolution';

interface UseEditModeInitializationArgs {
  editMode: EditMode | undefined;
  editModeResolution: EditModeResolution;
  existingTrials: Trial[];
  existingClasses: SyncableClassData[];
  people: User[];
  isDirty: boolean;
  /**
   * False while the show's trials are not known on this device yet. A draft built from a
   * "not yet loaded" empty trial list would be recorded as initialized and the trials
   * arriving later would never reach it (add-classes builds its trials from this list).
   */
  trialsReady?: boolean;
  /**
   * False until the wizard store has read its saved draft from this device. The edit draft
   * sets the new-show draft aside as it loads (MYK9-1794); before the read there is only the
   * empty pre-load state to set aside, and that would then be written over the saved draft.
   */
  draftReady?: boolean;
  loadDraft: (draft: ReturnType<typeof buildEditModeDraft>) => void;
}

export interface EditModeInitializationState {
  /** True when the show's existing officials could not be read. */
  officialsUnavailable: boolean;
  /** Clears the init guard so a retry re-runs the draft build. */
  resetInitialization: () => void;
}

/**
 * Decides whether to skip a draft (re-)initialization.
 *
 * Exported so the rule itself is testable: scoping it wrong is worse than not
 * having it. An earlier version compared only "have we initialized at all?"
 * against `isDirty`, so navigating from a dirty show A to show B's edit URL kept
 * A's draft mounted while the save wrote to B -- the cross-show overwrite this
 * whole hook exists to prevent.
 */
export function shouldSkipInitialization(input: {
  initializedKey: string | null;
  nextKey: string;
  showId: string;
  mode: string;
  isDirty: boolean;
}): boolean {
  if (input.initializedKey === input.nextKey) return true;

  // Late-replicating data is worth less than an edit in progress -- but ONLY
  // for the same show. A changed target must always re-initialize.
  const targetPrefix = `${input.showId}:${input.mode}`;
  const isSameTarget =
    input.initializedKey === targetPrefix ||
    input.initializedKey?.startsWith(`${targetPrefix}:`) === true;

  return isSameTarget && input.isDirty;
}

export function useEditModeInitialization({
  editMode,
  editModeResolution,
  existingTrials,
  existingClasses,
  people,
  isDirty,
  trialsReady = true,
  draftReady = true,
  loadDraft,
}: UseEditModeInitializationArgs): EditModeInitializationState {
  const initializedRef = useRef<string | null>(null);
  const [officialsUnavailable, setOfficialsUnavailable] = useState(false);

  useEffect(() => {
    if (!editMode || !trialsReady || !draftReady) return;

    const existingShow =
      editModeResolution.state === 'resolved' ? editModeResolution.show : undefined;
    if (!existingShow) return;

    const showTrials = existingTrials.filter(trial => trial.showId === editMode.showId);
    const showTrialIds = new Set(showTrials.map(trial => trial.id));
    const classCount = existingClasses.filter(c => showTrialIds.has(c.trialId)).length;
    const initializationKey =
      editMode.mode === 'add-trials'
        ? `${editMode.showId}:${editMode.mode}`
        : // The trial ids are part of the key: a trial arriving with zero classes changes
          // neither the class count nor anything else, and would otherwise never rebuild.
          `${editMode.showId}:${editMode.mode}:${[...showTrialIds].sort().join(',')}:${classCount}`;

    if (
      shouldSkipInitialization({
        initializedKey: initializedRef.current,
        nextKey: initializationKey,
        showId: editMode.showId,
        mode: editMode.mode,
        isDirty,
      })
    ) {
      return;
    }

    initializedRef.current = initializationKey;

    // Load with empty officials, then backfill asynchronously.
    loadDraft(buildEditModeDraft({ editMode, existingShow, showTrials, existingClasses, people }));

    getShowOfficials(existingShow.id)
      .then(officials => {
        setOfficialsUnavailable(false);
        // She may have left before this answered. Outside an edit visit the store holds a
        // new-show draft (or nothing), and this show's officials do not belong on it.
        if (useWizardStore.getState().parkedCreateDraft === null) return;
        const loaded = {
          secretary: officials.secretaries.map(s => s.personId),
          chairman: officials.chairmen.map(c => c.personId),
          steward: officials.stewards.map(s => s.personId),
        };
        useWizardStore.setState(state => ({
          show: { ...state.show, officials: loaded },
          // The save replaces only the officials that differ from these (MYK9-3571).
          editBaselineOfficials: { chairman: loaded.chairman, secretary: loaded.secretary },
        }));
      })
      .catch(() => {
        // The draft's empty officials are now indistinguishable from a show
        // that genuinely has none. Say so rather than letting validation
        // demand officials that may already exist.
        setOfficialsUnavailable(true);
      });
  }, [
    editMode,
    editModeResolution,
    existingTrials,
    existingClasses,
    people,
    isDirty,
    trialsReady,
    draftReady,
    loadDraft,
  ]);

  return {
    officialsUnavailable,
    // Only clears the guard when there is nothing to lose. Clearing it
    // unconditionally disarmed `wouldDiscardEdits` below, so pressing the
    // gate's "Try again" re-armed loadDraft over work in progress.
    resetInitialization: () => {
      if (!isDirty) initializedRef.current = null;
    },
  };
}
