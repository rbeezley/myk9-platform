import { useCallback, useRef, useState, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@/lib/notifications';
import { drawStateKey } from '@/components/shows/drawState';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { PanelSaveHandledError } from './panelSaveErrors';
import {
  blockedCard,
  inPageOrder,
  saveStagedCards,
  type SavedFirst,
  type StagedCard,
} from './stagedCards';
import { changedShowSaveData, hasShowChanges } from './ShowEditPanel.helpers';
import type { ShowEditFormData, ShowEditSaveData } from './ShowEditPanel.types';
import type { ShowEditTab } from '@/components/shows/showEditRoutes';
import type { PremiumPublishChoice } from './usePremiumPublishPrompt';

interface ShowEditSaveOptions {
  onSave: ((data: ShowEditSaveData) => unknown) | undefined;
  openedFormData: ShowEditFormData;
  askPremiumChoice: () => Promise<PremiumPublishChoice>;
  premiumEditedRef: RefObject<boolean>;
  stagedCards: StagedCard[];
  personnelDirty: boolean;
  savePersonnelDraft: () => Promise<boolean>;
  showId: string;
  jumpToSection: (section: ShowEditTab) => void;
}

/** The form fields a card's write is checked against, by what the card says it needs saved. */
const SAVED_FIRST_FIELDS = {
  'entry dates': ['entryOpenDate', 'entryOpenTime', 'entryCloseDate', 'entryCloseTime'],
  location: ['location'],
} as const satisfies Record<SavedFirst, readonly (keyof ShowEditSaveData)[]>;

/**
 * Edit show's one Save Changes (MYK9-3697). In order: anything that would refuse the Save, the
 * premium question, the cards, the show's own fields, Personnel (ahead of the show when it is
 * publishing). The first of these that does not
 * save stops the rest, so a premium published with the show reads everything it prints. A card
 * that is checked against a date or location still unsaved on the form is refused up front: it is
 * saved in a second step. `saving` holds the form still while the writes run.
 */
export function useShowEditSave({
  onSave,
  openedFormData,
  askPremiumChoice,
  premiumEditedRef,
  stagedCards,
  personnelDirty,
  savePersonnelDraft,
  showId,
  jumpToSection,
}: ShowEditSaveOptions) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  // What the last successful show save wrote, so a retry after a later failure does not send the
  // show's own fields (or ask the premium question) a second time.
  const savedShowDataRef = useRef(openedFormData);

  /** Asked before anything is written, so "Keep editing" really saves nothing (MYK9-2201). */
  const premiumChoice = useCallback(
    async (formData: ShowEditFormData): Promise<PremiumPublishChoice | null> => {
      const baseline = savedShowDataRef.current;
      if (!onSave || !hasShowChanges(baseline, formData)) return null;
      const changes = changedShowSaveData(baseline, formData);
      if (formData.publishExperience || !premiumEditedRef.current || !changes.generatedPremium) {
        return null;
      }
      const choice = await askPremiumChoice();
      // Nothing is saved; the panel stays open with the edits, and no failure toast appears.
      if (choice === 'cancel') throw new PanelSaveHandledError();
      return choice;
    },
    [onSave, askPremiumChoice, premiumEditedRef]
  );

  const saveShow = useCallback(
    async (formData: ShowEditFormData, choice: PremiumPublishChoice | null) => {
      const baseline = savedShowDataRef.current;
      // Nothing changed: nothing to save.
      if (!hasShowChanges(baseline, formData) || !onSave) return;
      const changes = changedShowSaveData(baseline, formData);
      if (choice === 'publish') {
        await onSave({ ...changes, publishExperience: true });
        savedShowDataRef.current = formData;
        return;
      }
      if (choice !== 'discard') {
        await onSave(changes);
        savedShowDataRef.current = formData;
        return;
      }
      const restOfShow: ShowEditSaveData = { ...changes };
      delete restOfShow.generatedPremium;
      delete restOfShow.inkSaver;
      // `changes` always carries the judge list (the caller diffs it), so a discard of the only
      // edit must not run a save just for that: it would reconcile judges another staff member
      // changed while this panel was open.
      const judgesChanged =
        JSON.stringify(formData.assignedJudges) !== JSON.stringify(baseline.assignedJudges);
      const otherChanges = Object.keys(restOfShow).some(key => key !== 'assignedJudges');
      if (otherChanges || judgesChanged) await onSave(restOfShow);
      savedShowDataRef.current = formData;
    },
    [onSave]
  );

  const showCard = useCallback((card: StagedCard, message: string): never => {
    // After the Save ends: until then the form is inert and nothing in it takes focus.
    setTimeout(() => {
      card.target()?.scrollIntoView?.({ block: 'center' });
      card.target()?.focus({ preventScroll: true });
    }, 0);
    notifications.error(message);
    throw new PanelSaveHandledError();
  }, []);

  const notSaved = useCallback(
    (failed: StagedCard[]) => {
      const [first] = failed;
      if (!first) return;
      const names = [...new Set(failed.map(card => card.label))].join(', ');
      showCard(first, `Not saved: ${names}. Your changes are still here.`);
    },
    [showCard]
  );

  const handleSave = useCallback(
    async (formData: ShowEditFormData) => {
      const cards = inPageOrder(stagedCards);
      // Refused before anything is written.
      const blocked = blockedCard(cards);
      if (blocked) showCard(blocked, `${blocked.label}: ${blocked.problem}`);
      // What a save would send: a day picked again in another form of the same date is no change.
      const unsaved = changedShowSaveData(savedShowDataRef.current, formData);
      for (const card of cards) {
        const need = card.needsSaved;
        if (need && SAVED_FIRST_FIELDS[need].some(key => key in unsaved)) {
          showCard(card, `Save the new ${need} first, then change ${card.label}.`);
        }
      }

      setSaving(true);
      try {
        const choice = await premiumChoice(formData);
        notSaved(await saveStagedCards(cards));
        // Officials are printed in what a publish sends out, so they go ahead of it; otherwise
        // the show's own fields save first (MYK9-2642).
        const savePersonnel = async () => {
          if (!personnelDirty || (await savePersonnelDraft())) return;
          jumpToSection('personnel');
          notifications.error(
            'Some officials or committee changes were not saved. See the Officials section.'
          );
          throw new PanelSaveHandledError();
        };
        const publishing = choice === 'publish' || Boolean(formData.publishExperience);
        if (publishing) await savePersonnel();
        await saveShow(formData, choice);
        // MYK9-3070: the draw settings read the entry window too; refresh them so the draw period
        // field checks against the dates just saved, not the ones from up to five minutes ago.
        void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
        void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
        if (!publishing) await savePersonnel();
      } finally {
        setSaving(false);
      }
    },
    [
      stagedCards,
      showCard,
      notSaved,
      premiumChoice,
      saveShow,
      queryClient,
      showId,
      personnelDirty,
      savePersonnelDraft,
      jumpToSection,
    ]
  );

  return { handleSave, saving };
}
