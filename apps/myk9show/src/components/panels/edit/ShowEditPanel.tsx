import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { z } from 'zod';
import { EditPanelWrapper } from './EditPanelWrapper';
import { PanelSaveHandledError, savedMessage } from './panelSaveErrors';
import { PersonnelDraftProvider, usePersonnelDraftState } from './usePersonnelDraft';
import { useAskBeforeLeaving } from './useAskBeforeLeaving';
import type { PanelLeaveControl } from './usePanelLeaveControl';
import {
  inPageOrder,
  saveStagedCards,
  StagedCardsContext,
  useStagedCardList,
  type StagedCard,
} from './stagedCards';
import { notifications } from '@/lib/notifications';
import { usePremiumPublishPrompt } from './usePremiumPublishPrompt';
import type { ShowEditPanelProps, ShowEditFormData, ShowEditSaveData } from './ShowEditPanel.types';
import { showToFormData, changedShowSaveData, hasShowChanges } from './ShowEditPanel.helpers';
import { showSchemas } from '@/lib/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dayOfEntrySettingsQueryOptions } from '@/components/shows/useDayOfEntrySettings';
import { withDayOfEntryClose } from './showEditDayOfEntryClose';
import { withPublishedEntryWindow } from './showEditPublishedWindow';
import { withDrawWindowMinimum } from './showEditDrawWindow';
import { drawStateKey, readDrawState } from '@/components/shows/drawState';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { waitListSettingsQueryOptions } from '@/components/shows/waitListSettingsQuery';
import { ShowEditForm } from './ShowEditForm';
import { locateShowField } from './ShowEditPanel.validationTab';
import {
  DEFAULT_SHOW_EDIT_TAB,
  SHOW_EDIT_LABEL,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import { showEditSectionRequest } from './showEditSections';
import { createSectionMemory } from './sections/usePanelSections';
import { useEditingPresence } from '@/features/show-presence/useEditingPresence';
import { PREMIUM_PENDING_REASON } from '@/features/premium/premiumPendingCopy';
import { EditingBadge } from '@/features/show-presence/EditingBadge';
import { PremiumDraftCacheProvider } from '@/features/premium/premiumDraftCache';
import { MoveTrialsFooter } from './moveTrials/MoveTrialsFooter';
import { MoveTrialsView } from './moveTrials/MoveTrialsView';
import { useMoveTrials } from './moveTrials/useMoveTrials';

// Cast needed: Zod's .optional() outputs `T | undefined` in its _output type,
// but exactOptionalPropertyTypes treats `field?: T` as "T when present, absent otherwise".
// The runtime behavior is identical — this just bridges the type-level gap.
const showEditSchema = showSchemas.edit as unknown as z.ZodSchema<ShowEditFormData>;

// Main component. `initialTab` and `initialFocus` are one-shot instructions naming where on the
// page to start: a counter bumped on the closed -> open edge re-seeds them, so a reopened panel
// never keeps the last place.
export const ShowEditPanel: React.FC<ShowEditPanelProps> = props => {
  const [prevOpen, setPrevOpen] = useState(props.open);
  const [session, setSession] = useState(0);
  // MYK9-3282: after the trials move, the form re-opens on the Premium section from the new dates.
  const [reopenTab, setReopenTab] = useState<ShowEditTab | undefined>(undefined);
  // MYK9-3661: Move all trials starts a fresh session, so what was left unsaved is really gone.
  const [startMoving, setStartMoving] = useState(false);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) {
      setSession(current => current + 1);
      setReopenTab(undefined);
      setStartMoving(false);
    }
  }
  return (
    <ShowEditPanelSession
      key={session}
      {...props}
      {...(reopenTab && { initialTab: reopenTab, initialFocus: null })}
      startMoving={startMoving}
      onReopenOn={(tab, moving = false) => {
        setStartMoving(moving);
        setReopenTab(tab);
        setSession(current => current + 1);
      }}
    />
  );
};

const ShowEditPanelSession: React.FC<
  ShowEditPanelProps & {
    startMoving: boolean;
    onReopenOn: (tab: ShowEditTab, moving?: boolean) => void;
  }
> = ({
  open,
  onClose,
  showId,
  showName,
  initialShowData,
  initialTab,
  initialFocus,
  onFocusHandled,
  onSave,
  onDelete,
  onEditTrial,
  onAssignJudges,
  enableAutoSave = false,
  onReopenOn,
  startMoving,
}) => {
  const moveTrials = useMoveTrials(showId, startMoving);
  // Phase 3 soft edit-awareness: advertise that this user has the show's edit
  // surface open — but ONLY while the panel is open (closed → undefined clears the
  // advisory). Rides the show presence channel; a clean no-op outside a
  // ShowPresenceProvider (e.g. when this panel is reused in ClubDetails).
  useEditingPresence('show', open ? showId : undefined);

  // The section, and at most one control in it, to scroll to.
  const [sectionRequest, setSectionRequest] = useState(() =>
    showEditSectionRequest(initialTab, initialFocus)
  );
  // A link followed from inside the open panel moves to the control it names.
  const [seenFocus, setSeenFocus] = useState(initialFocus);
  if (initialFocus !== seenFocus) {
    setSeenFocus(initialFocus);
    if (initialFocus) setSectionRequest(showEditSectionRequest(initialTab, initialFocus));
  }
  const jumpToSection = useCallback((section: ShowEditTab) => setSectionRequest({ section }), []);
  const [sectionMemory] = useState(() => createSectionMemory<ShowEditTab>());
  // MYK9-931: a failed Save moves to the first invalid field and focuses it.
  const handleValidationFail = useCallback((field: string) => {
    const location = locateShowField(field);
    if (location) setSectionRequest({ section: location.tab, targetId: location.elementId });
  }, []);

  // "Cancel show" in a blocked delete dialog links to this panel, which is already open
  // (the request is read once), so move to Basic Info where the Status select lives. Only
  // the scroll changes: unsaved edits elsewhere stay put.
  const deleteOption = useMemo(
    () =>
      onDelete && {
        ...onDelete,
        onBlockedAction: () => {
          setSectionRequest({ section: DEFAULT_SHOW_EDIT_TAB, targetId: 'status' });
          onDelete.onBlockedAction?.();
        },
      },
    [onDelete]
  );

  // MYK9-2144: while the Premium section regenerates, Save holds so the old premium cannot go out.
  const [premiumPending, setPremiumPending] = useState(false);

  // MYK9-2201: premium edits with the publish box unticked are asked about at Save.
  const premiumEditedRef = useRef(false);
  const onPremiumEditedChange = useCallback((edited: boolean) => {
    premiumEditedRef.current = edited;
  }, []);
  const { ask: askPremiumChoice, dialog: premiumPromptDialog } = usePremiumPublishPrompt();

  // Convert show data to form data
  const initialFormData = useMemo(() => showToFormData(initialShowData), [initialShowData]);

  // MYK9-2081: what the form held when it opened. The save sends only the fields that differ
  // from it, so a switch another device flipped since is never written back.
  const [openedFormData] = useState(() => showToFormData(initialShowData));

  // MYK9-2642: the Officials section's draft (officials, mailing addresses, committee).
  const queryClient = useQueryClient();
  const personnel = usePersonnelDraftState(showId);
  const { save: savePersonnelDraft, dirty: personnelDirty } = personnel;
  // MYK9-3697: what the cards below hold for Save Changes.
  const [stagedCards, reportStagedCard] = useStagedCardList();

  // What the last successful show save wrote, so a retry after a Personnel failure does not
  // send the show's own fields (or ask the premium question) a second time.
  const savedShowDataRef = useRef(openedFormData);

  const saveShow = useCallback(
    async (formData: ShowEditFormData) => {
      const baseline = savedShowDataRef.current;
      // Nothing changed: nothing to save.
      if (!hasShowChanges(baseline, formData)) return;
      if (!onSave) return;
      const changes = changedShowSaveData(baseline, formData);
      if (formData.publishExperience || !premiumEditedRef.current || !changes.generatedPremium) {
        await onSave(changes);
        savedShowDataRef.current = formData;
        return;
      }
      const choice = await askPremiumChoice();
      // Nothing is saved; the panel stays open with the edits, and no failure toast appears.
      if (choice === 'cancel') throw new PanelSaveHandledError();
      if (choice === 'publish') {
        await onSave({ ...changes, publishExperience: true });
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
    [onSave, askPremiumChoice]
  );

  // Handle save. MYK9-579 round 5: publishing now happens ONLY through the
  // status pill (ShowStatusPill.tsx), which already runs the Stripe-payouts
  // gate and surfaces enforce_show_publish_gate()'s DB-side refusal. The
  // Basic Info section's Status dropdown never offers "Published" for a
  // non-published show (ShowEditBasicInfoTab.tsx), so this panel's save path
  // cannot itself trigger a draft->published transition and needs no gate of
  // its own.
  // MYK9-2642: the show's own fields save first, then Personnel with the same RPCs its controls
  // used to call on change. MYK9-3697: then every card's staged changes. Anything that fails keeps
  // the panel open there, and what did save is not written again.
  const showCard = useCallback((card: StagedCard, message: string) => {
    card.target()?.scrollIntoView?.({ block: 'center' });
    card.target()?.focus({ preventScroll: true });
    notifications.error(message);
    throw new PanelSaveHandledError();
  }, []);

  const handleSave = useCallback(
    async (formData: ShowEditFormData) => {
      const cards = inPageOrder(stagedCards);
      // Refused before anything is written.
      const blocked = cards.find(card => card.problem);
      if (blocked) showCard(blocked, `${blocked.label}: ${blocked.problem}`);

      const writeCards = async (some: StagedCard[]) => {
        const failed = await saveStagedCards(some);
        const [first] = failed;
        if (!first) return;
        const names = [...new Set(failed.map(card => card.label))].join(', ');
        showCard(first, `Not saved: ${names}. Your changes are still here.`);
      };

      await writeCards(cards.filter(card => card.beforeShow));
      await saveShow(formData);
      // MYK9-3070: the draw settings read the entry window too; refresh them so the draw period field
      // checks against the dates just saved, not the ones from up to five minutes ago.
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
      if (personnelDirty && !(await savePersonnelDraft())) {
        jumpToSection('personnel');
        notifications.error(
          'Some officials or committee changes were not saved. See the Officials section.'
        );
        throw new PanelSaveHandledError();
      }
      await writeCards(cards.filter(card => !card.beforeShow));
    },
    [
      stagedCards,
      showCard,
      saveShow,
      queryClient,
      showId,
      personnelDirty,
      savePersonnelDraft,
      jumpToSection,
    ]
  );

  // MYK9-2433: a public show cannot clear an entry date; refuse before the local write.
  // MYK9-3065: and a show that takes day-of entries cannot move its close off the event day.
  const dayOfEntry = useQuery(dayOfEntrySettingsQueryOptions(showId)).data;
  // MYK9-3070: and a random-draw show cannot keep entries open for less than 7 days before its draw.
  const drawSettings = useQuery(waitListSettingsQueryOptions(showId)).data;
  // Once the draw has run the window is a record: the database stops checking it, and so does this form.
  const drawRan =
    useQuery({
      queryKey: drawStateKey(showId),
      queryFn: () => readDrawState(showId),
      enabled: drawSettings?.entryMethod === 'random_draw',
    }).data?.run != null;
  // Day-of entries being turned off by this Save is written first, so it no longer holds the close.
  const turningDayOfOff = stagedCards.some(card => card.name === 'day-of-off');
  const schema = useMemo(
    () =>
      withDrawWindowMinimum(
        withDayOfEntryClose(
          withPublishedEntryWindow(showEditSchema, initialShowData?.status, openedFormData),
          turningDayOfOff ? undefined : dayOfEntry,
          openedFormData
        ),
        drawSettings && { ...drawSettings, drawRan },
        openedFormData
      ),
    [initialShowData?.status, openedFormData, turningDayOfOff, dayOfEntry, drawSettings, drawRan]
  );

  const leaveControl = useRef<PanelLeaveControl | null>(null);
  const [askToLeave, leaveDialog] = useAskBeforeLeaving({
    control: leaveControl,
    saveBlockedReason: premiumPending ? PREMIUM_PENDING_REASON : undefined,
  });
  const unsavedOutsideForm = personnelDirty || stagedCards.length > 0;

  // MYK9-2236: above the panel, so premium edits outlive the body unmounting.
  return (
    <PremiumDraftCacheProvider>
      <PersonnelDraftProvider value={personnel}>
        <StagedCardsContext.Provider value={reportStagedCard}>
          <EditPanelWrapper<ShowEditFormData>
            open={open}
            onClose={onClose}
            title={SHOW_EDIT_LABEL}
            subtitle={`Editing details for ${showName}`}
            size="2xl"
            initialData={initialFormData}
            onSave={handleSave}
            schema={schema}
            enableAutoSave={enableAutoSave}
            saveLabel="Save Changes"
            keepContentWhileSaving
            cancelLabel="Cancel"
            onDelete={deleteOption}
            forceHasChanges={unsavedOutsideForm}
            hasUntrackedInput={unsavedOutsideForm}
            leaveControlRef={leaveControl}
            successMessage={data => savedMessage(data.name || showName)}
            onValidationFail={handleValidationFail}
            {...(moveTrials.isOpen && {
              footerOverride: (
                <MoveTrialsFooter
                  move={moveTrials}
                  onDone={onClose}
                  onPublishPremium={() => onReopenOn('premium')}
                />
              ),
            })}
            {...(premiumPending ? { saveBlockedReason: PREMIUM_PENDING_REASON } : {})}
          >
            {/* Advisory heads-up if another staff member already has this show open. */}
            <EditingBadge entityType="show" entityId={showId} className="mx-6 mt-4" />
            {moveTrials.isOpen ? (
              <MoveTrialsView move={moveTrials} />
            ) : (
              <ShowEditForm
                sectionRequest={sectionRequest}
                sectionMemory={sectionMemory}
                onSectionRequestHandled={() => {
                  setSectionRequest(null);
                  onFocusHandled?.();
                }}
                initialStatus={initialShowData?.status}
                savedOrganization={initialShowData?.organization}
                savedFormData={initialFormData}
                // Close this sheet first, then open the trial's Edit Trial on the same page.
                onEditTrial={
                  onEditTrial
                    ? trialId =>
                        askToLeave('trial', () => {
                          onClose();
                          onEditTrial(trialId);
                        })
                    : undefined
                }
                // Close this sheet first, then open Select classes.
                onAssignJudges={
                  onAssignJudges
                    ? () =>
                        askToLeave('judges', () => {
                          onClose();
                          onAssignJudges();
                        })
                    : undefined
                }
                onPremiumPendingChange={setPremiumPending}
                onPremiumEditedChange={onPremiumEditedChange}
                // Offered where the trial dialogs are: to someone who manages the show.
                {...(onEditTrial && {
                  onMoveAllTrials: () => askToLeave('moveTrials', () => onReopenOn('trials', true)),
                })}
              />
            )}
          </EditPanelWrapper>
        </StagedCardsContext.Provider>
      </PersonnelDraftProvider>
      {premiumPromptDialog}
      {leaveDialog}
    </PremiumDraftCacheProvider>
  );
};

// Re-export types for external consumers
export type { ShowEditPanelProps, ShowEditFormData } from './ShowEditPanel.types';

export default ShowEditPanel;
