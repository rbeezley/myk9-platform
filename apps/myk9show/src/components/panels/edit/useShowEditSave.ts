import { useCallback, useRef, useState, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@/lib/notifications';
import { drawStateKey } from '@/components/shows/drawState';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { PanelSaveHandledError } from './panelSaveErrors';
import { blockedCard, inPageOrder, saveStagedCards, type StagedCard } from './stagedCards';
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

/**
 * Edit show's one Save Changes (MYK9-3697). In order: anything that would refuse the Save, the
 * premium question, the cards, the show's own fields, Personnel. A card the server refuses before
 * the show's new dates are saved is written again after them. A premium is published only once
 * every card it prints has saved. `saving` holds the form still while the writes run.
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

  /** `publish: false` saves the fields and leaves the publication for a later call. */
  const saveShow = useCallback(
    async (formData: ShowEditFormData, choice: PremiumPublishChoice | null, publish = true) => {
      const baseline = savedShowDataRef.current;
      // Nothing changed: nothing to save.
      if (!hasShowChanges(baseline, formData) || !onSave) return;
      const changes = changedShowSaveData(baseline, formData);
      if (choice === 'publish' || formData.publishExperience) {
        await onSave({ ...changes, publishExperience: publish });
        if (publish) savedShowDataRef.current = formData;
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

      setSaving(true);
      try {
        const choice = await premiumChoice(formData);
        // Turning something off that would hold the show's own save: it must land first.
        notSaved(await saveStagedCards(cards.filter(card => card.beforeShow)));
        const refused = await saveStagedCards(cards.filter(card => !card.beforeShow));
        const publishing = choice === 'publish' || Boolean(formData.publishExperience);
        await saveShow(formData, choice, !(publishing && refused.length > 0));
        // MYK9-3070: the draw settings read the entry window too; refresh them so the draw period
        // field checks against the dates just saved, not the ones from up to five minutes ago.
        void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
        void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
        const stillRefused = await saveStagedCards(refused);
        if (publishing && refused.length > 0 && stillRefused.length === 0) {
          await saveShow(formData, choice);
        }
        if (personnelDirty && !(await savePersonnelDraft())) {
          jumpToSection('personnel');
          notifications.error(
            'Some officials or committee changes were not saved. See the Officials section.'
          );
          throw new PanelSaveHandledError();
        }
        notSaved(stillRefused);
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
