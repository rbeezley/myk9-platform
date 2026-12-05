/**
 * ShowEditPanel - Helper Functions
 *
 * Form data conversion and other pure logic.
 * Validation is handled by showSchemas.edit in @/lib/validation.
 */

import type { Show } from '@/types/show-types';
import type { ShowAscaFacts } from '@/services/replication/showAscaFactColumns';
import { getShowStyle } from '@/features/registries';
import { entryPick } from '@/features/_shared/entryWindowPick';
import { entryWindowDay } from '@/features/_shared/entryWindowMoment';
import { readExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import type { ShowEditFormData, ShowEditSaveData } from './ShowEditPanel.types';

// MYK9-2290: a cleared choice or box saves null, which clears the column.
export const ascaFactsFromForm = (formData: ShowEditFormData): ShowAscaFacts => {
  const status = formData.ascaSanctionStatus;
  const policy = formData.spectatorsPolicy;
  return {
    ...(status !== undefined && {
      ascaSanctionStatus: status === 'pending' || status === 'approved' ? status : null,
    }),
    ...(formData.scentsByLevel !== undefined && {
      scentsByLevel: formData.scentsByLevel.trim() || null,
    }),
    ...(policy !== undefined && {
      spectatorsPolicy: policy === 'allowed' || policy === 'not_allowed' ? policy : null,
    }),
    ...(formData.photographerContact !== undefined && {
      photographerContact: formData.photographerContact.trim() || null,
    }),
  };
};

// Convert Show to form data
export const showToFormData = (show: Partial<Show>): ShowEditFormData => {
  return {
    ...(show.id !== undefined && { id: show.id }),
    name: show.name || '',
    status: show.status || 'draft',
    organization: show.organization || '',
    clubId: show.clubId || '',
    startDate: show.startDate || '',
    endDate: show.endDate || '',
    location: show.location || '',
    savedVenue: {
      venueName: show.venueName ?? null,
      address: show.address ?? null,
      city: show.city ?? null,
      state: show.state ?? null,
      zipCode: show.zipCode ?? null,
    },
    entryOpenDate: show.entryOpenDate || '',
    entryCloseDate: show.entryCloseDate || '',
    // MYK9-2679: the stored times, `HH:MM` (the column default when this copy never read one).
    entryOpenTime: entryPick(show.entryOpenDate, show.entryOpenTime, 'open')?.time ?? '',
    entryCloseTime: entryPick(show.entryCloseDate, show.entryCloseTime, 'close')?.time ?? '',
    preEntryFee: show.preEntryFee || '',
    dayOfShowFee: show.dayOfShowFee || '',
    ...(show.juniorHandlerFee !== undefined ? { juniorHandlerFee: show.juniorHandlerFee } : {}),
    assignedJudges: show.assignedJudges || [],
    startingArmbandNumber: show.startingArmbandNumber ?? 100,
    ...(show.maxEntriesPerDog !== undefined && { maxEntriesPerDog: show.maxEntriesPerDog }),
    ...(show.maxTotalEntries !== undefined && { maxTotalEntries: show.maxTotalEntries }),
    isNationals: show.isNationals ?? false,
    acceptCheckPayments: show.acceptCheckPayments ?? false,
    acceptCashPayments: show.acceptCashPayments ?? false,
    clubName: show.clubName || '',
    logoUrl: show.logoUrl || '',
    confirmationMessage: show.confirmationMessage ?? '',
    ascaSanctionStatus: show.ascaSanctionStatus ?? '',
    scentsByLevel: show.scentsByLevel ?? '',
    spectatorsPolicy: show.spectatorsPolicy ?? '',
    photographerContact: show.photographerContact ?? '',
    trials: show.trials || [],
    feesAsOpened: {
      preEntryFee: show.preEntryFee || '',
      dayOfShowFee: show.dayOfShowFee || '',
      juniorHandlerFee: show.juniorHandlerFee,
    },
    // MYK9-2285: never hand the Premium tab the empty column default as a snapshot.
    experiencePublishedContent: readExperienceSnapshot(show.experiencePublishedContent),
    // Read show.style (migration 195) with fallback to landing_style (migration 192).
    // Map 'default' → 'monogram' so legacy rows never produce a value rejected by
    // the new shows_style_check constraint.
    style: getShowStyle(show),
    publishExperience: false,
    inkSaver: false,
  };
};

// Convert form data back to Show
// Cleared optional fields stay '' (MYK9-2433); the store maps '' to null before it writes, so
// no '' reaches a Postgres DATE/numeric column.
// Online entries are deliberately absent: they are always on and the column is RPC-owned
// (MYK9-979, MYK9-2164), so no form save can resend a stale copy of it.
export const formDataToShow = (formData: ShowEditFormData): Partial<Show> => ({
  name: formData.name,
  status: formData.status,
  organization: formData.organization,
  clubId: formData.clubId,
  // startDate / endDate are deliberately absent: a show's dates are its trials' dates
  // (MYK9-2131), kept by the database, so Show Edit never sends them.
  assignedJudges: formData.assignedJudges,
  startingArmbandNumber: formData.startingArmbandNumber,
  maxEntriesPerDog: formData.maxEntriesPerDog,
  maxTotalEntries: formData.maxTotalEntries,
  isNationals: formData.isNationals,
  acceptCheckPayments: formData.acceptCheckPayments,
  acceptCashPayments: formData.acceptCashPayments,
  style: formData.style,
  // An emptied box saves '', which the mapper and the replicated row turn into null.
  ...(formData.confirmationMessage !== undefined && {
    confirmationMessage: formData.confirmationMessage.trim(),
  }),
  ...ascaFactsFromForm(formData),
  // MYK9-2433: a cleared box is sent as '' so it clears the column (the store turns '' into
  // null). Dropping it here made Clear dates save nothing. A field that was empty and stays
  // empty is equal on both sides of changedShowSaveData, so it is still never sent.
  location: formData.location,
  entryOpenDate: formData.entryOpenDate,
  entryCloseDate: formData.entryCloseDate,
  // A time is sent only with a value: the columns are NOT NULL, and clearing a day keeps its time.
  ...(formData.entryOpenTime ? { entryOpenTime: formData.entryOpenTime } : {}),
  ...(formData.entryCloseTime ? { entryCloseTime: formData.entryCloseTime } : {}),
  preEntryFee: formData.preEntryFee,
  dayOfShowFee: formData.dayOfShowFee,
  // ASCA has no junior tier: clear a stale rate, but write nothing when there is none.
  ...(formData.organization === 'ASCA'
    ? formData.juniorHandlerFee
      ? { juniorHandlerFee: '' }
      : {}
    : formData.juniorHandlerFee !== undefined
      ? { juniorHandlerFee: formData.juniorHandlerFee.trim() }
      : {}),
});

export const formDataToShowSaveData = (formData: ShowEditFormData): ShowEditSaveData => ({
  ...formDataToShow(formData),
  ...(formData.publishExperience !== undefined && {
    publishExperience: formData.publishExperience,
  }),
  ...(formData.generatedPremium !== undefined && { generatedPremium: formData.generatedPremium }),
  ...(formData.inkSaver !== undefined && { inkSaver: formData.inkSaver }),
});

// MYK9-2081: the save names only the fields the user changed, compared after the same
// normalisation the save applies (trim, empty-to-omitted, ASCA junior fee). A switch or setting
// the form shows but the user never touched is never sent, so a copy opened before another
// device changed it cannot write the old value back. The judge list is the exception: the
// caller diffs it against the show's own list and reads a missing list as "no judges".
// MYK9-2679: an entry day is compared as the calendar day it names. The row holds it as a
// midnight-UTC timestamp and the picker hands back `YYYY-MM-DD`, so a time-only edit would
// otherwise resend the day and overwrite a day changed on another device since.
const ENTRY_DAY_KEYS = new Set(['entryOpenDate', 'entryCloseDate']);
const comparableValue = (key: string, value: unknown): unknown =>
  ENTRY_DAY_KEYS.has(key) && typeof value === 'string' ? (entryWindowDay(value) ?? value) : value;

export const changedShowSaveData = (
  initial: ShowEditFormData,
  current: ShowEditFormData
): ShowEditSaveData => {
  const before = formDataToShowSaveData(initial) as Record<string, unknown>;
  const after = formDataToShowSaveData(current) as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    const was = comparableValue(key, before[key]);
    if (JSON.stringify(comparableValue(key, value)) !== JSON.stringify(was)) changed[key] = value;
  }
  if ('assignedJudges' in after) changed.assignedJudges = after.assignedJudges;
  return changed as ShowEditSaveData;
};

// True when the user changed anything a save would send.
export const hasShowChanges = (initial: ShowEditFormData, current: ShowEditFormData): boolean => {
  const changed = changedShowSaveData(initial, current);
  const judgesChanged =
    JSON.stringify(current.assignedJudges) !== JSON.stringify(initial.assignedJudges);
  return Object.keys(changed).some(key => key !== 'assignedJudges') || judgesChanged;
};
