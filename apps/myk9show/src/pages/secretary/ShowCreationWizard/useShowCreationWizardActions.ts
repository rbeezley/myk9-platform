/**
 * Custom hook for Show Creation Wizard actions
 * Handles save, create, and publish operations
 */

import {
  dayTrialNumbers,
  fallbackTrialName,
  nextDisplayOrder,
  wizardStartMinutes,
} from './newTrialNumbering';
import { parseExplicitTrialNumber } from '../ReportsPage/dayTrialNumber';
import { useCallback, useRef } from 'react';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import type { SelfNavigationRef } from '@/components/navigation/UnsavedChangesRouteGuard';
import { useQueryClient } from '@tanstack/react-query';
import type { ShowPasscodes } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import { queryKeys } from '@/lib/queryClient';
import { copyCloneShowSettings, warnCloneSettingsNeedConnection } from './copyCloneShowSettings';
import { notifications } from '@/lib/notifications';
import { useWizardStore } from '@/store/wizardStore';
import { useShowStore } from '@/store/showStore';
import { useClubStore } from '@/store/clubStore';
import { useTrialStore, type TrialInput } from '@/store/trialStore';
import { deriveRegistryId, resolveBrowserTrialTimezone } from '@/features/registries';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useReplicationSyncActions } from '@/hooks/useReplicationSyncActions';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';
import { invalidateClassCaches } from '@/hooks/queries/useClassesDatabase';
import { saveWizardShowJudges, wizardEditJudgeBaseline } from './saveWizardShowJudges';
import type { Show } from '@/types/show-types';
import type { EditMode, ShowStatus } from './show-creation-wizard-types';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import {
  createClassDataFromWizard,
  showToShowInput,
  wizardEditShowUpdates,
  transformWizardDataToShow,
} from './showCreationWizardTransformers';
import { saveWizardShowOfficials } from './saveWizardShowOfficials';
import { publishInfoQueryKey } from '@/features/premium/usePublishInfo';
import {
  completePartialShowSave,
  isOfficialsNotAssignedError,
  reportShowSaveFailure,
} from './showSaveErrors';
import { saveShowAtomicOnline } from './saveShowAtomicOnline';
import {
  saveAndReportJudgeDayLimits,
  warnJudgeDayLimitsNeedConnection,
} from './saveWizardJudgeDayLimits';
import {
  saveAndReportEntryAcceptance,
  warnEntryAcceptanceNeedsConnection,
} from './saveWizardEntryAcceptance';
import { buildRuleMap, classesThisSaveWrites } from './buildRuleMap';
import type { SportClassRuleRow } from '@/types/sport-template-types';
import { plannedStartTimeForSave, requireTrialDate } from './trialPlannedStartTime';
import { createWizardClasses } from './createWizardClasses';
import { createDraftShow, finishShowSave } from './showSaveCompletion';
import {
  normalizeWizardClassSelections,
  assertAddClassesCreatesNoTrials,
  type NormalizedWizardClassSelection,
} from './classConfigurationValidation';

interface UseShowCreationWizardActionsOptions {
  editMode?: EditMode | undefined;
  /** Resolved launching trial (`resolveFocusTrialId`): where an edit-mode save returns to. */
  focusTrialId?: string | null | undefined;
  trialView: WizardTrialView;
  setIsLoading: (loading: boolean) => void;
  /**
   * The page's unsaved-changes guard counter. A successful save navigates on the secretary's
   * behalf, so it raises this around `navigate` and the guard does not prompt for the very
   * work that was just saved.
   */
  selfNavigationRef?: SelfNavigationRef | undefined;
  /**
   * Called once the show row exists. `passcodes` carries the freshly-generated
   * plaintexts from insert_show_passcodes — exactly once. Null if the passcode
   * insert failed (the show still saved); `passcodeError` keeps the secretary
   * on the success surface with a retry action.
   */
  onCreated?: (
    showId: string,
    showName: string,
    passcodes: ShowPasscodes | null,
    passcodeError?: string | null
  ) => void;
}

export function useShowCreationWizardActions({
  editMode,
  focusTrialId = null,
  trialView,
  setIsLoading,
  selfNavigationRef,
  onCreated,
}: UseShowCreationWizardActionsOptions) {
  const isSavingRef = useRef(false);
  // Keep a stable ref so saveShow's useCallback doesn't need to re-run when the
  // parent's inline onCreated arrow changes reference on every render.
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;
  const routerNavigate = useNavigate();
  const navigate = useCallback(
    ((...args: Parameters<NavigateFunction>) => {
      if (selfNavigationRef) selfNavigationRef.current += 1;
      try {
        return routerNavigate(...args);
      } finally {
        if (selfNavigationRef) selfNavigationRef.current -= 1;
      }
    }) as NavigateFunction,
    [routerNavigate, selfNavigationRef]
  );
  const queryClient = useQueryClient();

  const { show, trials, judgeDetails, resetWizard } = useWizardStore();
  const { addShow, updateShow, deleteShowCascading } = useShowStore();
  const { clubs } = useClubStore();
  const { addTrial: addTrialToStore, trials: existingTrials, loadTrialClasses } = useTrialStore();
  const { classes: existingDBClasses } = useClassStoreCompat();
  const { user } = useAuthContext();
  const { isOnline } = useNetworkStatus();
  const { triggerSync, syncTable } = useReplicationSyncActions();

  /**
   * Create trials in the trial store
   * Returns a map from wizard trial ID to actual DB UUID
   */
  const createTrials = useCallback(
    async (
      showId: string,
      showName: string,
      showOrganization: string,
      showTimezone: string | undefined
    ): Promise<Record<string, string>> => {
      const trialIdMap: Record<string, string> = {};
      // MYK9-831: same fallback the online create path uses — a draft saved
      // before the wizard's timezone field existed still gets a real zone
      // rather than the trials.timezone column's America/New_York default.
      const timezone = showTimezone || resolveBrowserTrialTimezone();

      // In edit mode, only add trials that don't already exist
      const trialsToAdd = editMode
        ? (() => {
            const existingTrialIds = existingTrials.filter(t => t.showId === showId).map(t => t.id);
            return trials.filter(wizardTrial => !existingTrialIds.includes(wizardTrial.id));
          })()
        : trials;

      // Also map existing trials (edit mode) to themselves
      if (editMode) {
        const existingTrialIds = existingTrials.filter(t => t.showId === showId).map(t => t.id);
        trials.forEach(wizardTrial => {
          if (existingTrialIds.includes(wizardTrial.id)) {
            trialIdMap[wizardTrial.id] = wizardTrial.id;
          }
        });
      }

      // Registry is show-wide (scoping §7): every trial under this show shares the
      // registry derived from the show's organization. Compute once.
      const registryId = deriveRegistryId(showOrganization);

      // Create trials sequentially — parallel Promise.all would leave a
      // partially-populated trialIdMap if one insert fails, causing classes
      // for the failed trial to be silently dropped with no trialId.
      // MYK9-2824: number from the show's existing trials, not from 1, so an added trial
      // lists after them and never ties the first trial's display_order.
      const showTrials = existingTrials.filter(t => t.showId === showId);
      const orderBase = nextDisplayOrder(showTrials.map(t => t.order)) - 1;
      const takenNames = new Set(showTrials.flatMap(t => (t.name ? [t.name] : [])));
      const heldNumbers = new Map<string, number[]>();
      for (const t of showTrials) {
        const held = parseExplicitTrialNumber(t.trialNumber) ?? 0;
        heldNumbers.set(t.trialDate, [...(heldNumbers.get(t.trialDate) ?? []), held]);
      }
      // A day's trials that hold no number still count, so the new one lands after them all.
      for (const [date, held] of heldNumbers) {
        heldNumbers.set(date, [...held, held.length]);
      }
      const dayNumbers = dayTrialNumbers(
        trialsToAdd.map(t => ({ date: t.trialDate, startMinutes: wizardStartMinutes(t) })),
        heldNumbers
      );

      for (const [index, wizardTrial] of trialsToAdd.entries()) {
        const trialName =
          trialView.effectiveNamesByTrialId.get(wizardTrial.id) ??
          fallbackTrialName(showTrials.length + index + 1, takenNames);
        const trialDate = requireTrialDate(wizardTrial, trialName);
        takenNames.add(trialName);
        const newTrial: TrialInput = {
          showId,
          showName,
          name: trialName,
          registryId,
          timezone,
          trialDate,
          trialNumber: dayNumbers[index]!,
          status: 'Upcoming',
          eventNumber: wizardTrial.eventNumber || '',
          type: trialName,
          trialType: wizardTrial.trialType || showOrganization,
          plannedStartTime: plannedStartTimeForSave(wizardTrial, trialName),
          order: String(orderBase + index + 1),
          maxTotalEntries: wizardTrial.entryLimit ?? null,
        };
        const savedTrial = await addTrialToStore(newTrial, user?.id || 'unknown');
        trialIdMap[wizardTrial.id] = savedTrial.id;
      }

      return trialIdMap;
    },
    [editMode, existingTrials, trials, addTrialToStore, user, trialView]
  );

  /**
   * Create classes for trials via offline-first replication.
   * Fetches sport_class_rules and bakes rule fields into each class record
   * so scoring works fully offline.
   */
  const createClasses = useCallback(
    async (
      showId: string,
      trialIdMap: Record<string, string>,
      normalizedClasses: readonly NormalizedWizardClassSelection[],
      ruleMap: ReadonlyMap<string, SportClassRuleRow>
    ) => {
      logger.debug('createClasses called', 'wizard', { showId, trialIdMap });

      const allClasses = createClassDataFromWizard(
        trials,
        trialIdMap,
        judgeDetails,
        showId,
        existingTrials,
        editMode,
        trialView,
        normalizedClasses
      );

      // In add-classes mode trial.classes also holds the show's stored classes; the
      // normalizer already left those out (retained), so everything here is new.
      const classesToCreate = allClasses;

      // Each class plus its class-level judge assignment (MYK9-479).
      await createWizardClasses(showId, classesToCreate, ruleMap);

      logger.debug(`Created ${classesToCreate.length} classes`, 'wizard');
    },
    // show.dayOfShowFee / show.preEntryFee intentionally excluded — fee changes
    // should not invalidate already-built class arrays mid-wizard.
    [trials, judgeDetails, existingTrials, editMode, trialView]
  );

  /**
   * Main save/create function - handles all save operations
   */
  const saveShow = useCallback(
    async (status: ShowStatus, shouldShowCompletion: boolean) => {
      // Prevent double submission
      if (isSavingRef.current) return;
      isSavingRef.current = true;

      let createdShowId: string | undefined;

      try {
        setIsLoading(true);
        // Validate every class this save will write before the show/trial writers below can
        // mutate data. Stored classes loaded for add-classes mode are retained, not re-validated.
        assertAddClassesCreatesNoTrials(
          editMode,
          trials,
          existingTrials.filter(t => t.showId === editMode?.showId).map(t => t.id)
        );
        const normalizedClasses = normalizeWizardClassSelections(
          show.organization,
          trials,
          editMode?.mode === 'add-classes' ? existingDBClasses : []
        );

        // New-show + online path: single atomic RPC
        // (create_show_with_children, migration 145) writes shows + trials +
        // classes + judge_assignments in one transaction. Replaces the legacy
        // multi-step flow below, which could leave orphaned rows on partial
        // failure. Edit-mode and offline paths still use the multi-step flow.
        if (!editMode?.showId && isOnline) {
          const {
            showId: realShowId,
            savedShow,
            passcodes,
            passcodeError,
          } = await saveShowAtomicOnline({
            show,
            trials,
            trialView,
            judgeDetails,
            clubs,
            status,
            queryClient,
            triggerSync,
          });

          loadTrialClasses().catch(() => {
            /* non-critical */
          });
          invalidateClassCaches(queryClient);

          // MYK9-3043: judge-day entry limits need the judge's assignment rows the RPC just wrote.
          await saveAndReportJudgeDayLimits(realShowId, trials, notifications);
          await saveAndReportEntryAcceptance(realShowId, notifications, { queryClient, syncTable });
          // MYK9-3064 / MYK9-3271: a cloned show takes its source's waivers and venue settings.
          await copyCloneShowSettings(realShowId, notifications, { queryClient, syncTable });

          // A draft save INSERTS a real show, so the wizard releases it whether
          // completion continues through the overlay or directly to show detail.
          // Keeping it resumable would mint a duplicate UUID on the next create.
          if (status === 'draft' || shouldShowCompletion) {
            resetWizard();
          }

          finishShowSave({
            status,
            shouldShowCompletion,
            // Create-only path: this whole branch is gated on
            // `!editMode?.showId && isOnline` above.
            editMode,
            returnTrialId: focusTrialId,
            showId: realShowId,
            showName: savedShow.name,
            passcodes,
            passcodeError,
            onCreated: onCreatedRef.current,
            navigate,
          });

          if (status === 'draft' && !shouldShowCompletion) {
            notifications.success(`${savedShow.name} saved as draft`);
          } else if (!onCreatedRef.current) {
            notifications.success(`${savedShow.name} added`);
          }

          logger.info(`Show saved successfully (${status})`, 'wizard', {
            showId: realShowId,
            showName: savedShow.name,
          });
          return;
        }

        // MYK9-3755: before the first write, so a class is never saved without its rule.
        const ruleMap = await buildRuleMap(
          classesThisSaveWrites(normalizedClasses, editMode, existingTrials)
        );

        // Transform wizard data to Show format
        const wizardShow = transformWizardDataToShow(
          show,
          trials,
          judgeDetails,
          clubs,
          status,
          editMode,
          trialView
        );

        // The judge list the edit draft was built from (MYK9-772): the save
        // writes the difference from it. Not the live store, which can gain
        // judges after the draft was built and would turn them into removals.
        const loadedJudges = wizardEditJudgeBaseline();
        const loadedOfficials = useWizardStore.getState().editBaselineOfficials;

        // Save to show store and get the real DB UUID back
        let savedShow: Show;
        if (editMode?.showId) {
          // Never status, style or online entries; the entry window only where it was edited.
          const updated = await updateShow(
            editMode.showId,
            wizardEditShowUpdates(wizardShow, useWizardStore.getState().editBaselineEntryWindow)
          );
          // null = show absent from the store (the cold-store case the wizard
          // now gates). Falling back to `wizardShow` toasted "saved
          // successfully" for a write that never happened.
          if (!updated) {
            throw new Error(
              'We couldn\u2019t save your changes because this show didn\u2019t load. Nothing was changed. Please reopen it and try again.'
            );
          }
          savedShow = updated;
        } else {
          savedShow = await addShow(showToShowInput(wizardShow));
          createdShowId = savedShow.id;
        }

        const realShowId = savedShow.id;

        // Seed React Query cache so pages find the show immediately while sync runs
        queryClient.setQueryData<Show>(showQueryKeys.detail(realShowId), savedShow);
        queryClient.setQueryData<Show[]>(showQueryKeys.lists(), old => {
          if (!old) return [savedShow];
          const exists = old.some(s => s.id === realShowId);
          return exists ? old.map(s => (s.id === realShowId ? savedShow : s)) : [savedShow, ...old];
        });

        // Create trials (awaited) and get wizard-ID → real-UUID mapping
        const trialIdMap = await createTrials(
          realShowId,
          savedShow.name,
          savedShow.organization,
          show.timezone
        );

        // Create classes using the real trial UUIDs (await for offline-first storage)
        await createClasses(realShowId, trialIdMap, normalizedClasses, ruleMap);
        // Same invalidation the retired Add Classes mutation did, right after the local class
        // writes (online or offline) and before anything below can fail or navigate: pages
        // that read the class caches must refetch, not wait out staleTime.
        invalidateClassCaches(queryClient, Object.values(trialIdMap));

        // Persist judge assignments to judge_assignments table
        const judgesSaved = await saveWizardShowJudges({
          showId: realShowId,
          isEdit: Boolean(editMode?.showId),
          loadedJudges,
          judges: wizardShow.assignedJudges || [],
        });
        if (!judgesSaved) {
          // Reload first: the store and query cache already hold the unsaved
          // list, so re-saving without a reload would find nothing to change.
          notifications.warning(
            'The show was saved, but its judges could not be updated. Restart the app, then open the show and save the judges again.'
          );
        }

        // Offline, the judges' assignment rows are not on the server yet.
        warnJudgeDayLimitsNeedConnection(trials, notifications);
        warnEntryAcceptanceNeedsConnection(notifications);
        warnCloneSettingsNeedConnection(notifications, editMode);

        // A new show throws OfficialsNotAssignedError on failure (a PARTIAL success -- the
        // show exists); an existing show replaces changed officials and reports here.
        // Both defer instead of failing when offline.
        const officialsSaved = await saveWizardShowOfficials({
          showId: realShowId,
          isEdit: Boolean(editMode?.showId),
          officials: show.officials,
          baseline: loadedOfficials,
          isOnline,
        });
        queryClient.invalidateQueries({ queryKey: ['shows', realShowId, 'officials'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.showOfficialsReports(realShowId) });
        queryClient.invalidateQueries({ queryKey: publishInfoQueryKey(realShowId) });

        // Second sync pass to flush the child INSERTs (trials/classes) we just
        // queued. Fire-and-forget — any failure flows through the global
        // `replication:sync-failed` toast listener.
        triggerSync().catch(syncError => {
          logger.warn('Post-create child sync failed', 'wizard', {
            error: syncError instanceof Error ? syncError.message : String(syncError),
          });
        });

        // Reload trial classes in background — don't block navigation
        loadTrialClasses().catch(() => {
          /* non-critical */
        });

        // Invalidate schedule timeline cache so the overview page shows new trials/classes
        queryClient.invalidateQueries({ queryKey: ['shows', realShowId, 'schedule-timeline'] });

        // See the atomic path above.
        if (status === 'draft' || shouldShowCompletion) {
          resetWizard();
        }

        // Offline / edit paths have no insert_show_passcodes wiring yet. Keep
        // the management surface available so the secretary can regenerate
        // codes after returning to the show settings page.
        finishShowSave({
          status,
          shouldShowCompletion,
          editMode,
          returnTrialId: focusTrialId,
          showId: realShowId,
          showName: savedShow.name,
          passcodes: null,
          passcodeError: null,
          onCreated: onCreatedRef.current,
          navigate,
        });

        // Edit saves return to the existing show; creation saves may use the
        // overlay instead of a toast so one-time passcodes remain visible.
        if (!judgesSaved || !officialsSaved) {
          // The warning above already says what saved and what did not.
        } else if (editMode?.showId) {
          notifications.success(`${savedShow.name} saved`);
        } else if (status === 'draft' && !shouldShowCompletion) {
          notifications.success(`${savedShow.name} saved as draft`);
        } else if (!onCreatedRef.current) {
          notifications.success(`${savedShow.name} added`);
        }

        logger.info(`Show saved successfully (${status})`, 'wizard', {
          showId: realShowId,
          showName: savedShow.name,
        });
      } catch (error) {
        // A show missing only its role grants is a PARTIAL SUCCESS. Deleting it
        // destroyed a completed show, and reporting "Failed to create show"
        // invited a retry that minted a new UUID and duplicated it.
        if (isOfficialsNotAssignedError(error)) {
          logger.warn('Show created without full official assignments', 'wizard', {
            showId: error.showId,
            failedCount: error.failedCount,
          });
          // The show and its judge assignments are committed, so the judge limits still apply.
          await saveAndReportJudgeDayLimits(error.showId, trials, notifications);
          await saveAndReportEntryAcceptance(error.showId, notifications, {
            queryClient,
            syncTable,
          });
          await copyCloneShowSettings(error.showId, notifications, { queryClient, syncTable });
          completePartialShowSave(error, {
            warn: notifications.warning,
            resetWizard,
            navigate,
            onCreated: onCreatedRef.current,
          });
          return;
        }

        // Compensating soft-delete: if the show was created but trials/classes
        // failed, remove it so the user isn't left with an orphaned show.
        if (createdShowId) {
          // Sync-remove from Zustand first so the orphan doesn't linger in the
          // list if the server-side soft delete fails (e.g. network down).
          useShowStore.setState(s => ({
            shows: s.shows.filter(sh => sh.id !== createdShowId),
            selectedShowId: s.selectedShowId === createdShowId ? '' : s.selectedShowId,
          }));
          deleteShowCascading(createdShowId).catch(deleteErr => {
            logger.warn('Compensating show delete failed after partial creation', 'wizard', {
              showId: createdShowId,
              error: deleteErr instanceof Error ? deleteErr.message : String(deleteErr),
            });
          });
          queryClient.removeQueries({ queryKey: showQueryKeys.detail(createdShowId) });
          queryClient.invalidateQueries({ queryKey: showQueryKeys.lists() });
        }
        logger.error('Error saving show', 'wizard', {}, error as Error);
        reportShowSaveFailure(error);
      } finally {
        setIsLoading(false);
        isSavingRef.current = false;
      }
    },
    [
      show,
      trials,
      trialView,
      judgeDetails,
      clubs,
      editMode,
      existingDBClasses,
      addShow,
      updateShow,
      deleteShowCascading,
      createTrials,
      createClasses,
      resetWizard,
      navigate,
      queryClient,
      triggerSync,
      syncTable,
      isOnline,
      setIsLoading,
      loadTrialClasses,
    ]
  );

  const handleCreateShow = useCallback(async () => {
    await createDraftShow(saveShow);
  }, [saveShow]);

  return { handleCreateShow };
}
