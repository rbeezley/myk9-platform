import type { EntryManagementEntry } from '@/types/entry-management-types';
import { compareClassOrder } from './entryClassOrder';
import { currentHandlerClashEntryIds } from './handlerClashLanding';
import { formMoneyCovered, formMoneyUnknown } from './enrollmentPayment';
import { groupEntriesByEnrollment, type EnrollmentGroup } from '@/utils/enrollmentGrouping';
import type { ExhibitorNote } from '@/features/exhibitor-notes/exhibitorNotes';
import {
  classifyEntryAttention,
  type EntryAttentionReason,
} from '@/features/entry-operations/attentionClassification';

export const SHOW_REGISTRATION_QUEUES = [
  'needs-review',
  'missing-information',
  'payment-due',
  // MYK9-3095: forms whose exhibitor left a note for the secretary.
  'has-note',
  'all',
] as const;

export type ShowRegistrationQueue = (typeof SHOW_REGISTRATION_QUEUES)[number];

export type ShowRegistrationQueueCounts = Record<ShowRegistrationQueue, number>;

export type ShowRegistrationActionId =
  'resolve-missing-information' | 'review-registration' | 'resolve-payment' | 'view-registration';

export interface ShowRegistrationRecommendedAction {
  id: ShowRegistrationActionId;
  label: string;
  affectedEntryIds: string[];
}

export interface ShowRegistrationGroup extends EnrollmentGroup {
  exhibitorName: string;
  exhibitorEmail: string;
  submittedAt: Date;
  dogCount: number;
  entryCount: number;
  classCount: number;
  attentionReasons: EntryAttentionReason[];
  recommendedAction: ShowRegistrationRecommendedAction;
  /** MYK9-3095: the note the form's exhibitor left for the secretary at checkout, if any. */
  exhibitorNote: FormExhibitorNote | null;
}

export function entryAttentionReasons(entry: EntryManagementEntry): EntryAttentionReason[] {
  return classifyEntryAttention({
    entryStatus: entry.entryStatus,
    rawEntryStatus: entry.rawEntryStatus,
    paymentStatus: entry.paymentStatus,
    enrollmentPaymentStatus: entry.enrollmentPaymentStatus,
    cardPaid: entry.cardPaid,
  });
}

/**
 * MYK9-2740: an entry whose money root did not load (a move-up whose source is missing) cannot
 * say it is due: its `pending` is the default stamp, the money sits on the source. Mirrors Show
 * Desk's `classifyRawEntryAttention`, which suppresses the same signal. Lifecycle reasons stay.
 */
export function projectedAttentionReasons(entry: EntryManagementEntry): EntryAttentionReason[] {
  const reasons = entryAttentionReasons(entry);
  return entry.moneyRootUnresolved === true
    ? reasons.filter(reason => reason !== 'payment_due')
    : reasons;
}

function getRecommendedAction(
  entries: EntryManagementEntry[],
  paymentCovered: boolean
): ShowRegistrationRecommendedAction {
  const affectedEntryIds = (reason: EntryAttentionReason) =>
    entries.filter(item => projectedAttentionReasons(item).includes(reason)).map(item => item.id);
  const missing = affectedEntryIds('missing_information');
  if (missing.length > 0) {
    return {
      id: 'resolve-missing-information',
      label: 'Resolve missing information',
      affectedEntryIds: missing,
    };
  }

  const pending = affectedEntryIds('pending_review');
  if (pending.length > 0) {
    return {
      id: 'review-registration',
      label: 'Review',
      affectedEntryIds: pending,
    };
  }

  // MYK9-2724: a form that holds what it owes has no payment to resolve.
  const payment = paymentCovered ? [] : affectedEntryIds('payment_due');
  if (payment.length > 0) {
    return {
      id: 'resolve-payment',
      label: 'Resolve payment',
      affectedEntryIds: payment,
    };
  }

  return {
    id: 'view-registration',
    label: 'View',
    affectedEntryIds: entries.map(item => item.id),
  };
}

/** MYK9-3095: an exhibitor's note as a form shows it, with who wrote it. */
export type FormExhibitorNote = ExhibitorNote & { authorId: string };

/**
 * MYK9-3095: the note left by the person who placed this form (`enrollments.handler_id`). Only the
 * payer counts: when the payer is unknown (the enrollment read failed) the form shows no note, so a
 * dog owner's note can never land on a form someone else placed for her dog.
 */
function formExhibitorNote(
  entries: readonly EntryManagementEntry[],
  notes: ReadonlyMap<string, ExhibitorNote> | undefined
): FormExhibitorNote | null {
  if (!notes || notes.size === 0) return null;
  const payerId = entries.find(entry => entry.enrollmentPayerId)?.enrollmentPayerId;
  const note = payerId ? notes.get(payerId) : undefined;
  return note && payerId ? { ...note, authorId: payerId } : null;
}

export function groupEntriesByShowRegistration(
  entries: EntryManagementEntry[],
  exhibitorNotes?: ReadonlyMap<string, ExhibitorNote>
): ShowRegistrationGroup[] {
  return groupEntriesByEnrollment(entries).map(group => {
    const firstEntry = group.entries[0];
    const submittedAt = group.entries.reduce(
      (oldest, item) => (item.submittedAt < oldest ? item.submittedAt : oldest),
      firstEntry?.submittedAt ?? new Date(0)
    );
    // MYK9-2724: the form's own money decides payment due, whatever its entries are stamped.
    // A form whose money cannot be read (a move-up's root not loaded) is never called covered.
    const paymentCovered = !formMoneyUnknown(group) && formMoneyCovered(group);
    const attentionReasons = [
      ...new Set(group.entries.flatMap(item => projectedAttentionReasons(item))),
    ].filter(reason => !(paymentCovered && reason === 'payment_due'));

    return {
      ...group,
      exhibitorName: firstEntry?.ownerName ?? 'Unknown exhibitor',
      exhibitorEmail: firstEntry?.ownerEmail ?? '',
      submittedAt,
      dogCount: new Set(group.entries.map(item => item.dogId)).size,
      entryCount: group.entries.length,
      classCount: group.entries.reduce((total, item) => total + item.classes.length, 0),
      attentionReasons,
      recommendedAction: getRecommendedAction(group.entries, paymentCovered),
      exhibitorNote: formExhibitorNote(group.entries, exhibitorNotes),
    };
  });
}

function groupMatchesQueue(group: ShowRegistrationGroup, queue: ShowRegistrationQueue): boolean {
  if (queue === 'all') return true;
  if (queue === 'needs-review') return group.attentionReasons.includes('pending_review');
  if (queue === 'missing-information') {
    return group.attentionReasons.includes('missing_information');
  }
  if (queue === 'has-note') return group.exhibitorNote !== null;
  return group.attentionReasons.includes('payment_due');
}

/** Several queues are a union: one form can need review AND have payment due (settled rule 8). */
function groupMatchesAnyQueue(
  group: ShowRegistrationGroup,
  queues: readonly ShowRegistrationQueue[]
): boolean {
  return queues.some(queue => groupMatchesQueue(group, queue));
}

/**
 * Forms that need something come before the rest (MYK9-1594): the list opens on every form, so
 * the work has to be at the top. The tie order is `getRecommendedAction`'s precedence (missing
 * information, then review, then payment); a form with several reasons sits where its first one
 * puts it.
 */
const ATTENTION_RANK: Record<ShowRegistrationActionId, number> = {
  'resolve-missing-information': 0,
  'review-registration': 1,
  'resolve-payment': 2,
  'view-registration': 3,
};

/** Attention first, then oldest submission first. Sorted before pagination, never after. */
export function compareShowRegistrations(
  left: ShowRegistrationGroup,
  right: ShowRegistrationGroup
): number {
  return (
    ATTENTION_RANK[left.recommendedAction.id] - ATTENTION_RANK[right.recommendedAction.id] ||
    left.submittedAt.getTime() - right.submittedAt.getTime()
  );
}

export function selectShowRegistrationQueue(
  groups: ShowRegistrationGroup[],
  queues: readonly ShowRegistrationQueue[]
): ShowRegistrationGroup[] {
  return groups.filter(group => groupMatchesAnyQueue(group, queues)).sort(compareShowRegistrations);
}

export interface ShowRegistrationTotals {
  /** Rows the queue lists. One registration can carry several entries. */
  registrationCount: number;
  /** Entries those registrations hold — the number the show page calls "Entries". */
  entryCount: number;
}

/**
 * The two totals Entry Management is asked about, from ONE pass over the same
 * groups the chips and the list are built from (MYK9-635).
 *
 * The bug report read "All registrations 514" against a show page saying 517
 * entries and concluded that "All" excluded the 3 in Needs review. It does not:
 * `groupMatchesQueue(group, 'all')` is `true` for every group, so All is every
 * queue including Needs review. The two numbers differ because they count
 * different THINGS — on `dededede-…010` the database has 517 live entries in
 * 514 registrations, and 514 + 3 was a coincidence. So the surface states both,
 * derived together, instead of showing one and implying the other.
 */
export function summarizeShowRegistrationTotals(
  groups: ShowRegistrationGroup[]
): ShowRegistrationTotals {
  return {
    registrationCount: groups.length,
    entryCount: groups.reduce((total, group) => total + group.entryCount, 0),
  };
}

export function getShowRegistrationQueueCounts(
  groups: ShowRegistrationGroup[]
): ShowRegistrationQueueCounts {
  return {
    'needs-review': groups.filter(group => groupMatchesQueue(group, 'needs-review')).length,
    'missing-information': groups.filter(group => groupMatchesQueue(group, 'missing-information'))
      .length,
    'payment-due': groups.filter(group => groupMatchesQueue(group, 'payment-due')).length,
    'has-note': groups.filter(group => groupMatchesQueue(group, 'has-note')).length,
    all: groups.length,
  };
}

export interface ShowRegistrationPage {
  items: ShowRegistrationGroup[];
  total: number;
  pageIndex: number;
  pageCount: number;
  rangeStart: number;
  rangeEnd: number;
}

export interface ShowRegistrationSearchResult {
  group: ShowRegistrationGroup;
  matchingEntryIds: string[];
}

export interface BuildShowRegistrationPageOptions {
  queues: readonly ShowRegistrationQueue[];
  search?: string;
  classIds?: readonly string[];
  /** Exact entries a link names: lists only the forms holding them, whatever the queue or scope. */
  entryIds?: readonly string[];
  trialClassIds?: readonly string[];
  pageIndex: number;
  pageSize?: number;
}

export interface BuiltShowRegistrationPage {
  page: ShowRegistrationPage;
  effectiveGroups: ShowRegistrationGroup[];
  matchingEntryIdsByGroup: Map<string, string[]>;
}

function normalizeSearchValue(value: string | null | undefined): string {
  return value?.trim().toLocaleLowerCase() ?? '';
}

function getEntrySearchDocument(group: ShowRegistrationGroup, entry: EntryManagementEntry): string {
  return normalizeSearchValue(
    [
      group.exhibitorName,
      group.exhibitorEmail,
      group.confirmationNumber,
      entry.confirmationNumber,
      entry.dogName,
      entry.dogRegisteredName,
      entry.handlerName,
      entry.armbandNumber,
      entry.entryNumber,
      ...entry.classes.flatMap(entryClass => [entryClass.name, entryClass.number]),
    ]
      .filter(Boolean)
      .join(' ')
  );
}

export function searchShowRegistrationGroups(
  groups: ShowRegistrationGroup[],
  query: string
): ShowRegistrationSearchResult[] {
  const tokens = normalizeSearchValue(query).split(/\s+/).filter(Boolean);

  return groups.flatMap(group => {
    const matchingEntryIds = group.entries
      .filter(entry => {
        const document = getEntrySearchDocument(group, entry);
        return tokens.every(token => document.includes(token));
      })
      .map(entry => entry.id);

    return matchingEntryIds.length > 0 ? [{ group, matchingEntryIds }] : [];
  });
}

export function entryClassId(entryClass: EntryManagementEntry['classes'][number]): string {
  return entryClass.classId ?? entryClass.id;
}

function groupsInClasses(
  groups: ShowRegistrationGroup[],
  classIds: Iterable<string>
): ShowRegistrationGroup[] {
  const allowed = new Set(classIds);
  return groups.filter(group =>
    group.entries.some(entry =>
      entry.classes.some(entryClass => allowed.has(entryClassId(entryClass)))
    )
  );
}

/**
 * Picked classes narrow WITHIN the selected trials (settled rule 12): when the trials' classes are
 * known the two lists intersect, so no row ever shows under a trial it is not in. With no class
 * picked, the selected trials' classes scope the list, but only when they are known.
 * `trialClassIds` undefined means "scope unknown": leave the groups unscoped rather than filter on
 * an empty allowlist that matches nothing.
 */
export function scopeShowRegistrationGroups(
  groups: ShowRegistrationGroup[],
  classIds: readonly string[] | undefined,
  trialClassIds: readonly string[] | undefined
): ShowRegistrationGroup[] {
  if (classIds && classIds.length > 0) {
    if (trialClassIds === undefined) return groupsInClasses(groups, classIds);
    const inTrials = new Set(trialClassIds);
    return groupsInClasses(
      groups,
      classIds.filter(id => inTrials.has(id))
    );
  }
  if (trialClassIds !== undefined) return groupsInClasses(groups, trialClassIds);
  return groups;
}

export function getScopedShowRegistrationQueueCounts(
  groups: ShowRegistrationGroup[],
  classIds: readonly string[] | undefined,
  trialClassIds: readonly string[] | undefined
): ShowRegistrationQueueCounts {
  return getShowRegistrationQueueCounts(
    scopeShowRegistrationGroups(groups, classIds, trialClassIds)
  );
}

export function getVisiblePageSelectionState(
  visibleGroups: ShowRegistrationGroup[],
  selectedIds: ReadonlySet<string>
): { allSelected: boolean; partiallySelected: boolean } {
  const selectedVisibleCount = visibleGroups.filter(group =>
    selectedIds.has(group.groupKey)
  ).length;
  const allSelected = visibleGroups.length > 0 && selectedVisibleCount === visibleGroups.length;

  return {
    allSelected,
    partiallySelected: selectedVisibleCount > 0 && !allSelected,
  };
}

export function buildShowRegistrationPage(
  groups: ShowRegistrationGroup[],
  options: BuildShowRegistrationPageOptions
): BuiltShowRegistrationPage {
  const matchingEntryIdsByGroup = new Map<string, string[]>();
  const search = options.search?.trim() ?? '';
  let effectiveGroups: ShowRegistrationGroup[];

  const namedIds = new Set(options.entryIds ?? []);
  if (namedIds.size > 0 && !search) {
    effectiveGroups = groups
      .filter(group => group.entries.some(entry => namedIds.has(entry.id)))
      .sort(compareShowRegistrations);
    // Marked from the entries AS THEY ARE NOW, so a handler change clears its pair (MYK9-2704).
    const stillClashing = currentHandlerClashEntryIds(
      groups.flatMap(group => group.entries),
      namedIds
    );
    effectiveGroups.forEach(group =>
      matchingEntryIdsByGroup.set(
        group.groupKey,
        group.entries.filter(entry => stillClashing.has(entry.id)).map(entry => entry.id)
      )
    );
  } else if (search) {
    const searchResults = searchShowRegistrationGroups(groups, search);
    searchResults.forEach(result => {
      matchingEntryIdsByGroup.set(result.group.groupKey, result.matchingEntryIds);
    });
    // Matches read in running order (trial date, then number), so one dog's forms across trials
    // are not scrambled by submission time (MYK9-3105). Attention order breaks ties.
    const earliestClass = new Map(
      searchResults.map(result => {
        const matching = new Set(result.matchingEntryIds);
        const classes = result.group.entries
          .filter(entry => matching.has(entry.id))
          .flatMap(entry => entry.classes)
          .sort(compareClassOrder);
        return [result.group.groupKey, classes[0] ?? {}] as const;
      })
    );
    effectiveGroups = searchResults
      .map(result => result.group)
      .sort(
        (left, right) =>
          compareClassOrder(
            earliestClass.get(left.groupKey) ?? {},
            earliestClass.get(right.groupKey) ?? {}
          ) || compareShowRegistrations(left, right)
      );
  } else {
    const scopedGroups = scopeShowRegistrationGroups(
      groups,
      options.classIds,
      options.trialClassIds
    );
    effectiveGroups = selectShowRegistrationQueue(scopedGroups, options.queues);
  }

  return {
    page: paginateShowRegistrations(effectiveGroups, options.pageIndex, options.pageSize ?? 50),
    effectiveGroups,
    matchingEntryIdsByGroup,
  };
}

export function paginateShowRegistrations(
  groups: ShowRegistrationGroup[],
  requestedPageIndex: number,
  pageSize = 50
): ShowRegistrationPage {
  const safePageSize = Math.max(1, pageSize);
  const pageCount = Math.max(1, Math.ceil(groups.length / safePageSize));
  const pageIndex = Math.min(Math.max(0, requestedPageIndex), pageCount - 1);
  const startIndex = pageIndex * safePageSize;
  const items = groups.slice(startIndex, startIndex + safePageSize);

  return {
    items,
    total: groups.length,
    pageIndex,
    pageCount,
    rangeStart: items.length > 0 ? startIndex + 1 : 0,
    rangeEnd: startIndex + items.length,
  };
}

export function getEntryRegistrationRowId(groupKey: string): string {
  return `entry-registration-${encodeURIComponent(groupKey)}`;
}
