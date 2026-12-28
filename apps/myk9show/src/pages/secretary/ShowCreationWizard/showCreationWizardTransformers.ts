/**
 * Data transformation utilities for the Show Creation Wizard
 */

import { feeMapOf, savedClassFee } from '@/components/shows/wizard/steps/wizardClassFees';
import type { Show } from '@/types/show-types';
import { toLocalDateOnly } from '@/utils/date-format';
import {
  entryPickDay,
  withoutUneditedEntryWindow,
  type EntryWindowFields,
} from '@/features/_shared/entryWindowPick';
import type { ShowInput } from '@/store/showStore';
import type { ClassData } from '@/components/classes/types/classTypes';
import { resolvePremiumStyle, type PremiumStyle } from '@/types/premium-types';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import type { JudgeDetailsMap, ShowStatus, EditMode } from './show-creation-wizard-types';
import type { NormalizedWizardClassSelection } from './classConfigurationValidation';
import { assertJuniorHandlerFee, wizardJuniorHandlerFee } from './wizardJuniorHandlerFee';
import { ownClassLimit } from '@/components/shows/wizard/steps/wizardLimits';

export interface WizardShowData {
  name: string;
  organization: string;
  startDate: string;
  endDate: string;
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  clubId: string;
  entryOpenDate: string;
  entryCloseDate: string;
  /** `HH:MM` as typed in the entry-period picker (MYK9-2679). */
  entryOpenTime?: string | undefined;
  entryCloseTime?: string | undefined;
  preEntryFee: number;
  dayOfShowFee: number;
  juniorHandlerFee?: number | undefined;
  startingArmbandNumber: number;
  officials: {
    secretary: string[];
    chairman: string[];
    steward: string[];
  };
  judgeIds: string[];
  acceptCheckPayments: boolean;
  acceptCashPayments: boolean;
  onlineEntriesEnabled?: boolean | undefined;
  /** IANA zone applied to every trial this show creates (MYK9-831). */
  timezone?: string | undefined;
  style?: PremiumStyle | undefined;
}

export interface WizardTrial {
  id: string;
  nameOverride?: string | undefined;
  /** The trial's day, `yyyy-MM-dd`, or '' while it has none. */
  trialDate: string;
  /** The start-time box as typed (see wizardStore); the source of truth for the saved time. */
  startTimeDraft?: string | undefined;
  eventNumber: string;
  trialType?: string | undefined;
  /** This trial's own entry limit (MYK9-3672); absent means no limit. */
  entryLimit?: number | undefined;
  classes: Array<{
    templateId: string;
    customizations: Record<string, unknown>;
    judgeId?: string | undefined;
  }>;
}

interface Club {
  id: string;
  name: string;
  email?: string;
  address: {
    street?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    country?: string;
  };
}

interface ExistingTrial {
  id: string;
  showId: string;
}

/**
 * Build a mapping from wizard trial IDs to actual database trial IDs
 */
export function buildTrialIdMapping(
  wizardTrials: WizardTrial[],
  showId: string,
  existingTrials: ExistingTrial[],
  editMode?: EditMode
): Record<string, string> {
  const trialIdMap: Record<string, string> = {};
  const baseId = Math.max(0, ...existingTrials.map(t => parseInt(t.id))) + 1;

  if (editMode) {
    // In edit mode, existing trials keep their IDs, only new trials get mapped
    const existingTrialIds = existingTrials.filter(t => t.showId === showId).map(t => t.id);

    let newTrialIndex = 0;
    wizardTrials.forEach(wizardTrial => {
      if (existingTrialIds.includes(wizardTrial.id)) {
        // Existing trial - use its existing ID
        trialIdMap[wizardTrial.id] = wizardTrial.id;
      } else {
        // New trial - generate a new ID
        const generatedId = String(baseId + newTrialIndex);
        trialIdMap[wizardTrial.id] = generatedId;
        newTrialIndex++;
      }
    });
  } else {
    // New show - all trials get new IDs
    wizardTrials.forEach((wizardTrial, index) => {
      const generatedId = String(baseId + index);
      trialIdMap[wizardTrial.id] = generatedId;
    });
  }

  return trialIdMap;
}

/**
 * Create ClassData objects for trials from wizard data
 */
export function createClassDataFromWizard(
  wizardTrials: WizardTrial[],
  trialIdMap: Record<string, string>,
  judgeDetails: JudgeDetailsMap,
  showId: string,
  existingTrials: ExistingTrial[],
  editMode: EditMode | undefined,
  trialView: WizardTrialView,
  normalizedClasses: readonly NormalizedWizardClassSelection[]
): ClassData[] {
  const classes: ClassData[] = [];
  // MYK9-3044: one fee per class across the show, resolved the way the fee grid shows it.
  const classFees = feeMapOf(wizardTrials);
  const normalizedBySource = new Map(
    normalizedClasses.map(selection => [`${selection.trialId}|${selection.sourceIndex}`, selection])
  );

  // In add-classes mode, process ALL trials (we're adding classes to existing trials).
  // In other edit modes, only create classes for NEW trials.
  const trialsToProcess =
    editMode && editMode.mode !== 'add-classes'
      ? (() => {
          const existingTrialIds = existingTrials.filter(t => t.showId === showId).map(t => t.id);
          return wizardTrials.filter(wizardTrial => !existingTrialIds.includes(wizardTrial.id));
        })()
      : wizardTrials;

  trialsToProcess.forEach(wizardTrial => {
    const trialId = trialIdMap[wizardTrial.id];

    if (trialId && wizardTrial.classes.length > 0) {
      wizardTrial.classes.forEach((cls, index) => {
        const normalized = normalizedBySource.get(`${wizardTrial.id}|${index}`);
        if (!normalized) return;
        const className = normalized.className;

        // Generate a proper UUID for the class
        const classId = crypto.randomUUID();

        const classData: ClassData = {
          id: classId,
          trialId: trialId,
          trial: trialView.effectiveNamesByTrialId.get(wizardTrial.id) ?? '',
          trialDate: wizardTrial.trialDate,
          trialNumber:
            wizardTrial.eventNumber || trialView.effectiveNamesByTrialId.get(wizardTrial.id) || '',
          classOrder: String(index + 1),
          status: 'Scheduled' as const,
          judge: judgeDetails[cls.judgeId || '']?.name || '',
          // Preserve the per-class judge UUID (not just the display name) so the
          // RPC payload can write a class-level judge_assignment. Dropping it
          // here is what left judges off the class-centric judge dashboard.
          judgeId: cls.judgeId || undefined,
          element: normalized.triple.element,
          level: normalized.triple.level,
          section: normalized.triple.section,
          hidesUsed: '0',
          distractionsUsed: '0',
          itemsUsed: '',
          timeLimit1: '3:00',
          timeLimit2: '',
          timeLimit3: '',
          photoUrl: '',
          className: className,
          // MYK9-1931: a class with no fee of its own charges the show's fee and follows it
          // when the show's fee changes; the show's fee is never copied here. MYK9-3044: a fee
          // set in the setup fee grid is the class's own fee (`classes.entry_fee`).
          entryFee: savedClassFee(cls, classFees),
          // MYK9-3043: a limit set on the Limits step is the class's own `classes.max_entries`.
          maxEntries: ownClassLimit(cls.customizations),
          templateId: cls.templateId,
        };

        classes.push(classData);
      });
    }
  });

  return classes;
}

/**
 * What an edit-mode save writes over the existing show. Never `status`: the Review buttons carry
 * a CREATE-time status ("Add Trials (Unpublished)") that would silently unpublish a live show.
 * Never `style`: the draft does not carry it, so the backfilled default would reset the club's
 * premium style. Never `onlineEntriesEnabled` (MYK9-979): RPC-owned and always on (MYK9-2164).
 * The entry window only where the secretary changed it from `entryWindowAsOpened` (MYK9-2679),
 * so an opening another device moved before this Save is not written back.
 */
export function wizardEditShowUpdates(
  show: Show,
  entryWindowAsOpened: EntryWindowFields | null
): Omit<ShowInput, 'status' | 'style' | 'onlineEntriesEnabled'> {
  const {
    status: _status,
    style: _style,
    onlineEntriesEnabled: _onlineEntries,
    ...updates
  } = showToShowInput(show);
  return withoutUneditedEntryWindow(updates, entryWindowAsOpened);
}

/**
 * Convert a Show object to ShowInput format
 */
export function showToShowInput(show: Show): ShowInput {
  return {
    name: show.name,
    organization: show.organization,
    // MYK9-2284: the calendar days the online create writes (buildCreateShowPayload),
    // not the wizard's local-midnight datetimes.
    startDate: toLocalDateOnly(show.startDate),
    endDate: toLocalDateOnly(show.endDate),
    location: show.location,
    latitude: show.latitude ?? null,
    longitude: show.longitude ?? null,
    status: show.status,
    events: show.events,
    source: show.source,
    // MYK9-2679: the days as picked, never derived from a converted Date.
    entryOpenDate: entryPickDay(show.entryOpenDate) ?? '',
    entryCloseDate: entryPickDay(show.entryCloseDate) ?? '',
    entryOpenTime: show.entryOpenTime,
    entryCloseTime: show.entryCloseTime,
    preEntryFee: show.preEntryFee,
    dayOfShowFee: show.dayOfShowFee,
    ...(show.juniorHandlerFee !== undefined ? { juniorHandlerFee: show.juniorHandlerFee } : {}),
    clubId: show.clubId,
    clubName: show.clubName,
    clubAddress: show.clubAddress,
    clubEmail: show.clubEmail,
    assignedJudges: show.assignedJudges,
    trials: show.trials,
    startingArmbandNumber: show.startingArmbandNumber,
    acceptCheckPayments: show.acceptCheckPayments,
    acceptCashPayments: show.acceptCashPayments,
    ...(show.onlineEntriesEnabled !== undefined
      ? { onlineEntriesEnabled: show.onlineEntriesEnabled }
      : {}),
    style: resolvePremiumStyle(show.style),
  };
}

/**
 * Transform wizard data to a Show object
 */
export function transformWizardDataToShow(
  show: WizardShowData,
  trials: WizardTrial[],
  judgeDetails: JudgeDetailsMap,
  clubs: Club[],
  status: ShowStatus,
  editMode: EditMode | undefined,
  trialView: WizardTrialView
): Show {
  // Use existing ID in edit mode, or generate new ID for new shows
  const showId = editMode
    ? editMode.showId
    : (() => {
        const timestamp = Date.now();
        const randomSuffix = Math.floor(Math.random() * 1000);
        return `wizard-${timestamp}-${randomSuffix}`;
      })();

  assertJuniorHandlerFee(show, [...feeMapOf(trials).values()]);
  const juniorHandlerFee = wizardJuniorHandlerFee(show);

  // Look up club information
  const selectedClub = clubs.find(club => club.id === show.clubId);

  // Transform judge assignments
  const assignedJudges = show.judgeIds.map(judgeId => {
    const judge = judgeDetails[judgeId];
    return {
      judgeId,
      judgeName: judge?.name || 'Unknown Judge',
      assignedDate: new Date().toISOString().split('T')[0],
      email: judge?.email,
      phone: judge?.phone,
    };
  });

  // Transform trials
  const showTrials = trials.map((trial, index) => ({
    id: trial.id,
    name: trialView.effectiveNamesByTrialId.get(trial.id) ?? '',
    date: trial.trialDate,
    trialNumber: `${index + 1}`,
    status: 'Upcoming',
  }));

  return {
    id: showId,
    name: show.name,
    organization: show.organization,
    startDate: show.startDate,
    endDate: show.endDate,
    location: show.location,
    latitude: show.latitude ?? null,
    longitude: show.longitude ?? null,
    status: status,
    events: [],
    source: 'myK9Show' as const,
    entryOpenDate: show.entryOpenDate,
    entryCloseDate: show.entryCloseDate,
    entryOpenTime: show.entryOpenTime,
    entryCloseTime: show.entryCloseTime,
    preEntryFee: show.preEntryFee.toString(),
    dayOfShowFee: show.dayOfShowFee.toString(),
    ...(juniorHandlerFee !== undefined ? { juniorHandlerFee: String(juniorHandlerFee) } : {}),
    clubId: show.clubId,
    clubName: selectedClub?.name || 'Unknown Club',
    clubAddress: selectedClub
      ? [
          selectedClub.address.street,
          selectedClub.address.city,
          selectedClub.address.state,
          selectedClub.address.zipCode,
          selectedClub.address.country,
        ]
          .filter(Boolean)
          .join(', ')
      : '',
    clubEmail: selectedClub?.email || '',
    logoUrl: '',
    coverImageUrl: '',
    accentColor: '',
    assignedJudges,
    stats: [],
    trials: showTrials,
    startingArmbandNumber: show.startingArmbandNumber ?? 100,
    acceptCheckPayments: show.acceptCheckPayments,
    acceptCashPayments: show.acceptCashPayments,
    ...(show.onlineEntriesEnabled !== undefined
      ? { onlineEntriesEnabled: show.onlineEntriesEnabled }
      : {}),
    style: resolvePremiumStyle(show.style),
  };
}
