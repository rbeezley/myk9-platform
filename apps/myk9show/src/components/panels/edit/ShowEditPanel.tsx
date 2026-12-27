import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { z } from 'zod';
import { EditPanelWrapper } from './EditPanelWrapper';
import { PanelSaveHandledError, savedMessage } from './panelSaveErrors';
import { PersonnelDraftProvider, usePersonnelDraftState } from './usePersonnelDraft';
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
import { usePanelValidationNavigation } from './usePanelValidationNavigation';
import { locateShowField } from './ShowEditPanel.validationTab';
import {
  DEFAULT_SHOW_EDIT_TAB,
  SHOW_EDIT_LABEL,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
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

// Main component. The tab lives in the panel so a failed Save can move to the
// tab holding the first invalid field (MYK9-931). `initialTab` is a one-shot
// instruction: a counter bumped on the closed -> open edge re-seeds it, so a
// reopened panel never keeps the last tab.
export const ShowEditPanel: React.FC<ShowEditPanelProps> = props => {
  const [prevOpen, setPrevOpen] = useState(props.open);
  const [session, setSession] = useState(0);
  // MYK9-3282: after the trials move, the form re-opens on the Premium tab from the new dates.
  const [reopenTab, setReopenTab] = useState<ShowEditTab | undefined>(undefined);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) {
      setSession(current => current + 1);
      setReopenTab(undefined);
    }
  }
  return (
    <ShowEditPanelSession
      key={session}
      {...props}
      {...(reopenTab && { initialTab: reopenTab })}
      onReopenOn={tab => {
        setReopenTab(tab);
        setSession(current => current + 1);
      }}
    />
  );
};

const ShowEditPanelSession: React.FC<
  ShowEditPanelProps & { onReopenOn: (tab: ShowEditTab) => void }
> = ({
  open,
  onClose,
  showId,
  showName,
  initialShowData,
  initialTab,
  onSave,
  onDelete,
  onEditTrial,
  enableAutoSave = false,
  onReopenOn,
}) => {
  const moveTrials = useMoveTrials(showId);
  // Phase 3 soft edit-awareness: advertise that this user has the show's edit
  // surface open — but ONLY while the panel is open (closed → undefined clears the
  // advisory). Rides the show presence channel; a clean no-op outside a
  // ShowPresenceProvider (e.g. when this panel is reused in ClubDetails).
  useEditingPresence('show', open ? showId : undefined);

  const { activeTab, setActiveTab, handleValidationFail } =
    usePanelValidationNavigation<ShowEditTab>(initialTab ?? DEFAULT_SHOW_EDIT_TAB, locateShowField);

  // "Cancel show" in a blocked delete dialog links to this panel, which is already open
  // (the tab is seeded once), so move to Basic Info where the Status select lives. Only
  // the tab changes: unsaved edits on other tabs stay put.
  const deleteOption = useMemo(
    () =>
      onDelete && {
        ...onDelete,
        onBlockedAction: () => {
          setActiveTab(DEFAULT_SHOW_EDIT_TAB);
          onDelete.onBlockedAction?.();
        },
      },
    [onDelete, setActiveTab]
  );

  // MYK9-2144: while the Premium tab regenerates, Save holds so the old premium cannot go out.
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

  // MYK9-2642: the Personnel tab's draft (officials, mailing addresses, committee).
  const queryClient = useQueryClient();
  const personnel = usePersonnelDraftState(showId);
  const { save: savePersonnelDraft, dirty: personnelDirty } = personnel;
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
  // Basic Info tab's Status dropdown never offers "Published" for a
  // non-published show (ShowEditBasicInfoTab.tsx), so this panel's save path
  // cannot itself trigger a draft->published transition and needs no gate of
  // its own.
  // MYK9-2642: the show's own fields save first, then Personnel with the same RPCs its controls
  // used to call on change. A Personnel failure keeps the panel open on that tab, each failure
  // on its own field.
  const handleSave = useCallback(
    async (formData: ShowEditFormData) => {
      await saveShow(formData);
      // MYK9-3070: the draw settings read the entry window too; refresh them so the draw period field
      // checks against the dates just saved, not the ones from up to five minutes ago.
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
      if (!personnelDirty) return;
      const allSaved = await savePersonnelDraft();
      if (allSaved) return;
      setActiveTab('personnel');
      notifications.error(
        'Some officials or committee changes were not saved. See the Personnel tab.'
      );
      throw new PanelSaveHandledError();
    },
    [saveShow, queryClient, showId, personnelDirty, savePersonnelDraft, setActiveTab]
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
  const schema = useMemo(
    () =>
      withDrawWindowMinimum(
        withDayOfEntryClose(
          withPublishedEntryWindow(showEditSchema, initialShowData?.status, openedFormData),
          dayOfEntry,
          openedFormData
        ),
        drawSettings && { ...drawSettings, drawRan },
        openedFormData
      ),
    [initialShowData?.status, openedFormData, dayOfEntry, drawSettings, drawRan]
  );

  // MYK9-2236: above the panel, so premium edits outlive the body and tab unmounts.
  return (
    <PremiumDraftCacheProvider>
      <PersonnelDraftProvider value={personnel}>
        <EditPanelWrapper<ShowEditFormData>
          open={open}
          onClose={onClose}
          title={SHOW_EDIT_LABEL}
          subtitle={`Editing details for ${showName}`}
          size="xl"
          initialData={initialFormData}
          onSave={handleSave}
          schema={schema}
          enableAutoSave={enableAutoSave}
          saveLabel="Save Changes"
          cancelLabel="Cancel"
          onDelete={deleteOption}
          forceHasChanges={personnelDirty}
          hasUntrackedInput={personnelDirty}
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
              activeTab={activeTab}
              onTabChange={setActiveTab}
              initialStatus={initialShowData?.status}
              savedOrganization={initialShowData?.organization}
              savedFormData={initialFormData}
              // Close this sheet first, then open the trial's Edit Trial on the same page.
              onEditTrial={
                onEditTrial
                  ? trialId => {
                      onClose();
                      onEditTrial(trialId);
                    }
                  : undefined
              }
              onPremiumPendingChange={setPremiumPending}
              onPremiumEditedChange={onPremiumEditedChange}
              // Offered where the trial dialogs are: to someone who manages the show.
              {...(onEditTrial && { onMoveAllTrials: moveTrials.open })}
            />
          )}
        </EditPanelWrapper>
      </PersonnelDraftProvider>
      {premiumPromptDialog}
    </PremiumDraftCacheProvider>
  );
};

// Re-export types for external consumers
export type { ShowEditPanelProps, ShowEditFormData } from './ShowEditPanel.types';

export default ShowEditPanel;
