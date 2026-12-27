import { parseListParam, serializeListParam } from '@/components/list-toolkit';
import {
  SHOW_REGISTRATION_QUEUES,
  type ShowRegistrationGroup,
  type ShowRegistrationQueue,
} from './showRegistrationProjection';

/** Query param that scrolls the Waitlist tab to the judge-day limits (MYK9-3054). */
export const JUDGE_LIMITS_FOCUS_PARAM = 'focus';
export const JUDGE_LIMITS_FOCUS_VALUE = 'judge-limits';
/** The Waitlist page's param that opens one judge-day's wait list: `<judgeId>|<yyyy-mm-dd>`. */
export const JUDGE_DAY_PARAM = 'judgeDay';

export const ENTRY_MANAGEMENT_COCKPIT_TABS = ['registrations', 'exceptions'] as const;
export type EntryManagementCockpitTab = (typeof ENTRY_MANAGEMENT_COCKPIT_TABS)[number];

export const ENTRY_MANAGEMENT_EXCEPTIONS = [
  'move-ups',
  'pulls',
  'waitlist',
  'registration-needed',
  'check-in',
] as const;
export type EntryManagementException = (typeof ENTRY_MANAGEMENT_EXCEPTIONS)[number];

/**
 * Every view `writeCockpitView` can select (MYK9-795): the four registration queues plus the
 * four exception panes.
 * The two id spaces are disjoint, so one `activeId` can describe either.
 */
export type EntryManagementViewId = ShowRegistrationQueue | EntryManagementException;

export interface EntryManagementCockpitState {
  tab: EntryManagementCockpitTab;
  exception: EntryManagementException;
  /**
   * The registration queues shown together, never empty: exactly `['all']`, or one or more of
   * the others in menu order (docs/plan-entries-filter-button.md, settled rule 1). A URL that
   * names none opens on `['all']`: every form, with no status filter (MYK9-1594, replacing the
   * Needs review default of MYK9-1276).
   */
  queues: ShowRegistrationQueue[];
  search: string;
  trialIds: string[];
  classIds: string[];
  /**
   * Exact entries a link names (the Finish list's handler line, MYK9-2704). Narrows the list to the
   * forms holding them and marks those dogs. Only a link writes it; any filter change drops it.
   */
  entryIds: string[];
  registrationKey: string | null;
  /**
   * The one entry a link names (the launcher's entry result, MYK9-2941): its form is focused and
   * that entry is marked. Only a link writes it; any filter or focus change drops it.
   */
  markedEntryId: string | null;
}

export interface CockpitNormalizationContext {
  validRegistrationKeys?: ReadonlySet<string>;
  entryToRegistration?: ReadonlyMap<string, string>;
  /** The show's trial ids, only once they have loaded; until then `trial` ids are kept as written. */
  knownTrialIds?: ReadonlySet<string>;
  /** The show's class ids, only once every trial's classes have loaded. */
  knownClassIds?: ReadonlySet<string>;
  /**
   * The selected trials' class ids, only once each of them has loaded. A picked class narrows
   * WITHIN the selected trials (settled rule 12), so one outside them (a stale or hand-edited
   * link) is dropped rather than shown under a trial it does not belong to.
   */
  selectedTrialClassIds?: ReadonlySet<string>;
}

export function getCockpitNormalizationContext(
  groups: readonly ShowRegistrationGroup[]
): CockpitNormalizationContext {
  const validRegistrationKeys = new Set<string>();
  const entryToRegistration = new Map<string, string>();

  groups.forEach(group => {
    validRegistrationKeys.add(group.groupKey);
    group.entries.forEach(entry => entryToRegistration.set(entry.id, group.groupKey));
  });

  return { validRegistrationKeys, entryToRegistration };
}

function isEntryManagementException(value: string | null): value is EntryManagementException {
  return ENTRY_MANAGEMENT_EXCEPTIONS.includes(value as EntryManagementException);
}

function getLegacyException(source: URLSearchParams): EntryManagementException | null {
  const tab = source.get('tab');
  const attention = source.get('attention');
  const entryTab = source.get('entryTab');
  const oldQueue = source.get('queue');
  const explicit = source.get('exception');

  if (isEntryManagementException(explicit)) return explicit;
  if (tab === 'move-ups' || attention === 'move-ups' || entryTab === 'move-ups') return 'move-ups';
  if (
    tab === 'pulls' ||
    attention === 'pulled' ||
    entryTab === 'scratches' ||
    (tab === 'exceptions' && oldQueue === 'pulled')
  ) {
    return 'pulls';
  }
  if (tab === 'waitlist' || attention === 'waitlist' || entryTab === 'waitlist') return 'waitlist';
  if (tab === 'exceptions') return 'move-ups';
  return null;
}

/**
 * Queues in menu order, without repeats or unknown values. All is exclusive and wins over the
 * others, so a hand-edited link never hides anything. Empty when nothing was recognised.
 */
export function canonicalQueues(values: readonly string[]): ShowRegistrationQueue[] {
  const known = SHOW_REGISTRATION_QUEUES.filter(queue => values.includes(queue));
  return known.includes('all') ? ['all'] : known;
}

function getQueues(source: URLSearchParams): {
  queues: ShowRegistrationQueue[];
  named: boolean;
} {
  const named = (queues: ShowRegistrationQueue[]) => ({ queues, named: true });
  const canonical = canonicalQueues(parseListParam(source.get('queue')));
  if (canonical.length > 0) return named(canonical);
  if (source.get('payment') === 'pending') return named(['payment-due']);

  const legacy = source.get('attention') ?? source.get('entryTab');
  if (legacy === 'missing_information') return named(['missing-information']);
  if (legacy === 'all' || legacy === 'accepted' || legacy === 'issues') return named(['all']);
  // The "Review N pending" links ask for Needs review by name.
  if (legacy === 'pending') return named(['needs-review']);
  return { queues: ['all'], named: false };
}

/** The ids in a list param, dropping any the loaded list does not know (kept while unknown). */
function getIds(raw: string | null, known: ReadonlySet<string> | undefined): string[] {
  const ids = parseListParam(raw);
  return known ? ids.filter(id => known.has(id)) : ids;
}

function setListParam(params: URLSearchParams, key: string, values: readonly string[]): void {
  const serialized = serializeListParam(values);
  if (serialized) params.set(key, serialized);
  else params.delete(key);
}

function getRegistrationKey(
  source: URLSearchParams,
  context: CockpitNormalizationContext
): string | null {
  const canonical = source.get('registration');
  const legacyEntry = source.get('entry');
  const candidate =
    canonical ?? (legacyEntry ? context.entryToRegistration?.get(legacyEntry) : null);
  if (!candidate) return null;
  if (context.validRegistrationKeys && !context.validRegistrationKeys.has(candidate)) return null;
  return candidate;
}

/**
 * The entry a link marks. Kept as written until the roster has loaded; then only while it still
 * belongs to the focused form, so a stale link or a focus moved by hand marks nothing.
 */
function getMarkedEntryId(
  source: URLSearchParams,
  registrationKey: string | null,
  context: CockpitNormalizationContext
): string | null {
  const entryId = source.get('entry');
  if (!entryId) return null;
  if (!context.entryToRegistration) return entryId;
  return registrationKey && context.entryToRegistration.get(entryId) === registrationKey
    ? entryId
    : null;
}

export function normalizeEntryManagementCockpitParams(
  source: URLSearchParams,
  context: CockpitNormalizationContext = {}
): {
  params: URLSearchParams;
  state: EntryManagementCockpitState;
  /** Class ids the link named that this page cannot show, so the page can say so (MYK9-1996). */
  droppedClassIds: string[];
} {
  const exception = getLegacyException(source) ?? 'move-ups';
  const tab: EntryManagementCockpitTab = getLegacyException(source)
    ? 'exceptions'
    : 'registrations';
  const { queues, named: queuesNamed } = getQueues(source);
  const rawSearch = source.get('search') ?? source.get('person') ?? '';
  const search = rawSearch.trim() ? rawSearch : '';
  const trialIds =
    tab === 'registrations' ? getIds(source.get('trial'), context.knownTrialIds) : [];
  const classIds =
    tab === 'registrations'
      ? getIds(source.get('class'), context.knownClassIds).filter(
          id =>
            trialIds.length === 0 ||
            !context.selectedTrialClassIds ||
            context.selectedTrialClassIds.has(id)
        )
      : [];
  const droppedClassIds =
    tab === 'registrations'
      ? parseListParam(source.get('class')).filter(id => !classIds.includes(id))
      : [];
  const entryIds = tab === 'registrations' ? parseListParam(source.get('dogs')) : [];
  const registrationKey = tab === 'registrations' ? getRegistrationKey(source, context) : null;
  const markedEntryId =
    // A search or a named-dogs landing has its own marks, so a link carrying either marks no entry.
    tab === 'registrations' && !search && entryIds.length === 0
      ? getMarkedEntryId(source, registrationKey, context)
      : null;
  const params = new URLSearchParams();

  if (tab === 'exceptions') {
    params.set('tab', 'exceptions');
    if (exception !== 'move-ups') params.set('exception', exception);
    // The Check-in desk's "not checked in" filter (a link the Overview chip can target).
    const checkin = source.get('checkin');
    if (exception === 'check-in' && (checkin === 'pending' || checkin === 'done')) {
      params.set('checkin', checkin);
    }
    // The Waitlist tab's scroll target ("Entry limits" in the Show tools): kept so it survives
    // this rewrite, which runs before the judge-day cards have loaded.
    if (
      exception === 'waitlist' &&
      source.get(JUDGE_LIMITS_FOCUS_PARAM) === JUDGE_LIMITS_FOCUS_VALUE
    ) {
      params.set(JUDGE_LIMITS_FOCUS_PARAM, JUDGE_LIMITS_FOCUS_VALUE);
    }
    // The Show Desk judge view's "N waiting" link names its judge-day (MYK9-3662): same rewrite.
    const judgeDay = source.get(JUDGE_DAY_PARAM);
    if (exception === 'waitlist' && judgeDay) params.set(JUDGE_DAY_PARAM, judgeDay);
  } else {
    if (queuesNamed) setListParam(params, 'queue', queues);
    if (search) params.set('search', search);
    setListParam(params, 'trial', trialIds);
    setListParam(params, 'class', classIds);
    setListParam(params, 'dogs', entryIds);
    if (registrationKey) params.set('registration', registrationKey);
    if (markedEntryId) params.set('entry', markedEntryId);
  }

  return {
    params,
    droppedClassIds,
    state: {
      tab,
      exception,
      queues,
      search,
      trialIds,
      classIds,
      entryIds,
      registrationKey,
      markedEntryId,
    },
  };
}

export function writeCockpitQueues(
  source: URLSearchParams,
  queues: readonly ShowRegistrationQueue[]
): URLSearchParams {
  const next = new URLSearchParams(source);
  const canonical = canonicalQueues(queues);
  const written = canonical.length > 0 ? canonical : (['all'] as const);
  // A queue the user picks is always written, so a link keeps the pick.
  setListParam(next, 'queue', written);
  next.delete('dogs');
  next.delete('registration');
  next.delete('entry');
  return next;
}

export function writeCockpitSearch(source: URLSearchParams, search: string): URLSearchParams {
  const next = new URLSearchParams(source);
  if (search.trim()) next.set('search', search);
  else next.delete('search');
  next.delete('dogs');
  next.delete('registration');
  next.delete('entry');
  return next;
}

export function writeCockpitFocus(
  source: URLSearchParams,
  registrationKey: string | null
): URLSearchParams {
  const next = new URLSearchParams(source);
  if (registrationKey) next.set('registration', registrationKey);
  else next.delete('registration');
  next.delete('entry');
  return next;
}

/**
 * Trials and classes in one write, so a gesture that changes both (picking a trial drops the
 * classes it no longer offers) never races two writes on stale params (settled rule 4). A class
 * without a trial is valid: before a trial is picked, every class in the show is offered.
 */
export function writeCockpitScope(
  source: URLSearchParams,
  trialIds: readonly string[],
  classIds: readonly string[]
): URLSearchParams {
  const next = new URLSearchParams(source);
  setListParam(next, 'trial', trialIds);
  setListParam(next, 'class', classIds);
  next.delete('dogs');
  next.delete('registration');
  next.delete('entry');
  return next;
}

export function writeCockpitTab(
  source: URLSearchParams,
  tab: EntryManagementCockpitTab
): URLSearchParams {
  const next = new URLSearchParams(source);
  if (tab === 'registrations') {
    next.delete('tab');
    next.delete('exception');
    next.delete('checkin');
    return next;
  }

  next.set('tab', 'exceptions');
  next.delete('exception');
  next.delete('queue');
  next.delete('search');
  next.delete('trial');
  next.delete('class');
  next.delete('dogs');
  next.delete('registration');
  next.delete('entry');
  return next;
}

export function writeCockpitException(
  source: URLSearchParams,
  exception: EntryManagementException
): URLSearchParams {
  const next = writeCockpitTab(source, 'exceptions');
  if (exception === 'move-ups') next.delete('exception');
  else next.set('exception', exception);
  return next;
}

/**
 * Selects one of the seven unified views (MYK9-795): the four registration
 * queues route through the Registrations tab, the other three swap in the
 * Exceptions workspace's dedicated pane. One setter for any single view, so the
 * page never has to know which id space a click landed in.
 */
export function writeCockpitView(
  source: URLSearchParams,
  viewId: EntryManagementViewId
): URLSearchParams {
  if ((ENTRY_MANAGEMENT_EXCEPTIONS as readonly string[]).includes(viewId)) {
    return writeCockpitException(source, viewId as EntryManagementException);
  }
  return writeCockpitQueues(writeCockpitTab(source, 'registrations'), [
    viewId as ShowRegistrationQueue,
  ]);
}
