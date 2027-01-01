import { SELECT_CLASSES } from '@/pages/secretary/selectClassesRoutes';
import { getPaperScoringClassHref } from '@/pages/scoring/scoringRoutes';
import { toLocalDateOnly } from '@/utils/date-format';
import { getReportScopeSearchParams } from '@/lib/reports/reportScope';
import type { ReportScope } from '@/lib/reports/types';

import { ENTRY_DOG_PARAM, readEntryDogId } from '@/features/registration/entryDogContext';
import { parseCockpitDays, serializeCockpitDays } from './cockpitDayFilter';
import { parseCockpitStatuses, serializeCockpitStatuses } from './cockpitStatusFilter';
import { parseCockpitList, serializeCockpitList } from './cockpitClassFilters';
import type { CockpitClassFilters } from './secretaryCockpitTypes';

export interface CockpitUrlState extends CockpitClassFilters {
  /** The ticked show days; empty or absent means every day (MYK9-1719). */
  selectedDays?: readonly string[] | undefined;
  focusedClassId?: string | undefined;
  anchor?: string | undefined;
  /**
   * The class the secretary picked (MYK9-1727, MYK9-2693): unlike `focus`, which also records the
   * automatic default, only a click writes it. A picked class stays open when her own work moves
   * it out of the filter, including after a round trip to another page.
   */
  pickedClassId?: string | undefined;
  /** The schedule grouped by judge (MYK9-3662); absent means by trial, the default. */
  groupBy?: 'judge' | undefined;
}

export function getCockpitAnchorElementId(anchor: string): string {
  return `cockpit-anchor-${encodeURIComponent(anchor)}`;
}

export function normalizeCockpitUrlState(params: URLSearchParams): CockpitUrlState {
  // A lone status is every older link; a comma list is the ticked set; `all` or junk is none.
  const statuses = parseCockpitStatuses(params.get('filter'));
  // No `day` means All days, the show home's default (MYK9-955). A lone date is the older
  // single-day link; a comma list is the ticked set.
  const selectedDays = parseCockpitDays(params.get('day'));
  const focusedClassId = params.get('focus')?.trim() || undefined;
  const anchor = params.get('anchor')?.trim() || undefined;
  const pickedClassId = params.get('pick')?.trim() || undefined;
  return {
    selectedDays,
    statuses,
    judges: parseCockpitList(params.get('judge')),
    elements: parseCockpitList(params.get('element')),
    levels: parseCockpitList(params.get('level')),
    classIds: parseCockpitList(params.get('class')),
    ...(focusedClassId ? { focusedClassId } : {}),
    ...(anchor ? { anchor } : {}),
    ...(pickedClassId ? { pickedClassId } : {}),
    ...(params.get('group') === 'judge' ? { groupBy: 'judge' as const } : {}),
  };
}

export function writeCockpitUrlState(
  previous: URLSearchParams,
  state: CockpitUrlState
): URLSearchParams {
  const params = new URLSearchParams();
  const day = serializeCockpitDays(state.selectedDays);
  if (day) params.set('day', day);
  const filter = serializeCockpitStatuses(state.statuses);
  if (filter) params.set('filter', filter);
  // MYK9-1785: Judge, Element and Level ride beside `filter`, each a comma list.
  for (const [param, values] of [
    ['judge', state.judges],
    ['element', state.elements],
    ['level', state.levels],
    ['class', state.classIds],
  ] as const) {
    const serialized = serializeCockpitList(values);
    if (serialized) params.set(param, serialized);
  }
  if (state.focusedClassId) params.set('focus', state.focusedClassId);
  if (state.anchor) params.set('anchor', state.anchor);
  if (state.pickedClassId) params.set('pick', state.pickedClassId);
  if (state.groupBy) params.set('group', state.groupBy);

  const requestedToolId = previous.get('tool')?.trim();
  if (requestedToolId) params.set('tool', requestedToolId);

  // MYK9-2075: an open trial packet (`?packet=<trialId>`) rides along like `tool`, so the
  // cockpit's own focus/anchor normalization cannot close a panel a link just opened. The
  // panel's close handler deletes it itself.
  const requestedPacket = previous.get('packet')?.trim();
  if (requestedPacket) params.set('packet', requestedPacket);

  // MYK9-825/826, renamed `rosterFilter` -> `view` by MYK9-812: the
  // People-at-show roster's own view (`usePeopleRosterUrlState`, e.g.
  // `needs-check-in`) rides in a param distinct from this state's own
  // `filter`. CockpitUrlState has no concept of it, so without carrying it
  // forward here (same as `tool` above) a cockpit-driven URL rewrite — e.g.
  // selecting a day or focusing a class — would silently drop it on the
  // next `writeCockpitUrlState` call, resetting the roster to "All
  // exhibitors" on reopen/refresh.
  const requestedRosterView = previous.get('view')?.trim();
  if (requestedRosterView) params.set('view', requestedRosterView);

  // MYK9-3730: the dog carried from "Enter a show" rides along, or the desk's own rewrite on
  // opening takes away the "Enter <dog>" button above it.
  const entryDogId = readEntryDogId(previous);
  if (entryDogId) params.set(ENTRY_DOG_PARAM, entryDogId);

  // Select classes is a mode of this schedule (MYK9-1324): a day chip or a tick's rewrite must
  // not leave it, nor lose the `returnTo` its Done restores.
  if (previous.get('select') === SELECT_CLASSES) {
    params.set('select', SELECT_CLASSES);
    const returnTo = previous.get('returnTo');
    if (returnTo) params.set('returnTo', returnTo);
  }

  return params;
}

/** Adds `returnTo` to the query, ahead of any `#fragment` the link lands on. */
export function withReturnTo(href: string, returnTo?: string): string {
  if (!returnTo) return href;
  const hashAt = href.indexOf('#');
  const path = hashAt === -1 ? href : href.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : href.slice(hashAt);
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}returnTo=${encodeURIComponent(returnTo)}${fragment}`;
}

export function getCockpitPaperScoringHref(input: { classId: string; returnTo: string }): string {
  return withReturnTo(getPaperScoringClassHref(input.classId), input.returnTo);
}

export function getCockpitReportHref(input: {
  reportId: string;
  scope: ReportScope;
  returnTo: string;
}): string {
  const params = getReportScopeSearchParams(input.scope);
  params.set('report', input.reportId);
  return withReturnTo(
    `/shows/${encodeURIComponent(input.scope.showId)}/reports?${params.toString()}`,
    input.returnTo
  );
}

/**
 * MYK9-1036: the Result Catalog for ONE judge's day. The judge is named by id, the same identity
 * the Show Map groups on; the day is the trial date. The Reports page resolves both against the
 * show's classes, so no trial or class rides along.
 */
export function getCockpitJudgeDayCatalogHref(input: {
  showId: string;
  judgeId: string;
  date: string;
  returnTo: string;
}): string {
  const params = new URLSearchParams({
    report: 'result-catalog',
    judgeId: input.judgeId,
    day: input.date,
  });
  return withReturnTo(
    `/shows/${encodeURIComponent(input.showId)}/reports?${params.toString()}`,
    input.returnTo
  );
}

/** Entry Forms with one class selected (`class`, the param the tab switch carries, MYK9-1996). */
export function getCockpitEntryFormsHref(input: { showId: string; classId: string }): string {
  const params = new URLSearchParams({ class: input.classId });
  return `/shows/${encodeURIComponent(input.showId)}/entries?${params.toString()}`;
}

/** The id of the Results tab's "Finish the show" list, so a link can land on it. */
export const FINISH_LIST_ANCHOR = 'finish-the-show';

/** The "Finish the show" list at the top of the Finish tab (MYK9-1945, MYK9-2693). */
export function getCockpitFinishListHref(input: { showId: string; returnTo?: string }): string {
  return withReturnTo(
    `/shows/${encodeURIComponent(input.showId)}/results#${FINISH_LIST_ANCHOR}`,
    input.returnTo
  );
}

export function getCockpitSubmitResultsHref(input: {
  showId: string;
  trialId?: string;
  returnTo?: string;
}): string {
  // Submit Results is a STEP inside the Results tab now (MYK9-630 phase 2), not
  // a route of its own, so `step` rides in the query with everything else.
  const params = new URLSearchParams();
  params.set('step', 'submit');
  if (input.trialId) params.set('trialId', input.trialId);
  return withReturnTo(
    `/shows/${encodeURIComponent(input.showId)}/results?${params.toString()}`,
    input.returnTo
  );
}

/** The secretary's home: the manager Overview at `/shows/:id` (MYK9-955). */
export function getShowHomeHref({
  showId,
  state,
}: {
  showId: string;
  state: CockpitUrlState;
}): string {
  const params = writeCockpitUrlState(new URLSearchParams(), state);
  const query = params.toString();
  return `/shows/${encodeURIComponent(showId)}${query ? `?${query}` : ''}`;
}

/**
 * One class on Show Desk (MYK9-2119): the show home with this class focused. Focus and day travel
 * TOGETHER or not at all. Show Desk's `focusClass` only searches the SELECTED day's classes and
 * falls back to another class when the focused id is not among them, so a focus with no day on a
 * multi-day show opens the wrong class. With no usable day the link just opens the desk.
 * `normalizeCockpitUrlState` drops a `day` that is not YYYY-MM-DD, so the day is normalised here.
 */
export function getShowDeskClassHref({
  showId,
  classId,
  day,
}: {
  showId: string;
  classId: string;
  day?: string | null | undefined;
}): string {
  const dateOnly = day ? toLocalDateOnly(day) : null;
  return getShowHomeHref({
    showId,
    state: {
      statuses: [],
      ...(dateOnly ? { selectedDays: [dateOnly], focusedClassId: classId } : {}),
    },
  });
}

/**
 * MYK9-2693: Show Desk listing exactly the classes a Finish line counted, on every day. One class
 * whose day is known also opens focused on that day; the list stays filtered either way, so a
 * bookmarked line shows the same set as clicking it.
 */
export function getShowDeskClassSetHref({
  showId,
  classes,
  focusedClassId,
}: {
  showId: string;
  classes: readonly { id: string; day?: string | null | undefined }[];
  /**
   * MYK9-2877: a member of the set to open focused (the first unposted class). With no `day` the
   * schedule spans every day, so the focus needs none. A one-class set whose day is known focuses itself on that day instead.
   */
  focusedClassId?: string | undefined;
}): string {
  const only = classes.length === 1 ? classes[0] : undefined;
  const onlyDay = only?.day ? toLocalDateOnly(only.day) : null;
  return getShowHomeHref({
    showId,
    state: {
      statuses: [],
      classIds: classes.map(c => c.id),
      ...(only && onlyDay ? { selectedDays: [onlyDay], focusedClassId: only.id } : {}),
      ...(!(only && onlyDay) && focusedClassId && classes.some(c => c.id === focusedClassId)
        ? { focusedClassId }
        : {}),
    },
  });
}

/**
 * MYK9-2075: the show home on a trial's day with that trial's before-trial packet panel open. The
 * packet opens on what still needs printing. The checklist line and the next trial's card share it.
 */
export function getTrialPacketHref(
  showId: string,
  trial: { id: string; date?: string | null | undefined }
): string {
  const home = getShowHomeHref({
    showId,
    state: { statuses: [], selectedDays: parseCockpitDays(trial.date) },
  });
  return `${home}${home.includes('?') ? '&' : '?'}packet=${encodeURIComponent(trial.id)}`;
}

/**
 * MYK9-1320: the workbench for ONE trial. `day` set to the trial's date opens every trial on that
 * day, and `anchor` scrolls to this trial's header. A trial with no date keeps the All days view,
 * where the anchor still finds its header.
 */
export function getShowHomeTrialHref(
  showId: string,
  trial: { id: string; date?: string | null | undefined }
): string {
  return getShowHomeHref({
    showId,
    state: {
      statuses: [],
      selectedDays: parseCockpitDays(trial.date),
      anchor: trial.id,
    },
  });
}

/**
 * Where a "back" link from a cockpit deep link returns, and what it is called.
 * Accepts the show home (`/shows/:id`) of the expected show, and the retired
 * Show Day URLs (`/show-day`, `/show-desk`) a `returnTo` in an open tab may
 * still carry, which now mean the home too (MYK9-957), and the show's Needs Attention tab
 * (MYK9-3254); anything else is refused.
 */
export function resolveShowDeskReturn(
  candidate: string | null | undefined,
  expectedShowId?: string
): { href: string; label: string } | null {
  if (!candidate?.startsWith('/') || candidate.startsWith('//')) return null;
  let url: URL;
  try {
    url = new URL(candidate, 'https://myk9.internal');
  } catch {
    return null;
  }
  if (url.origin !== 'https://myk9.internal') return null;
  const match = url.pathname.match(/^\/shows\/([^/]+)(\/(?:show-day|show-desk|attention))?$/);
  if (!match?.[1]) return null;
  let showId: string;
  try {
    showId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (expectedShowId && showId !== expectedShowId) return null;
  // MYK9-3254: a link followed from the Needs Attention tab comes back to that tab.
  if (match[2] === '/attention') {
    return {
      href: `/shows/${encodeURIComponent(showId)}/attention`,
      label: 'Back to Needs Attention',
    };
  }
  const state = normalizeCockpitUrlState(url.searchParams);
  return { href: getShowHomeHref({ showId, state }), label: 'Back to show' };
}

/**
 * The show home's query after Select classes' Done (MYK9-956/1324): the cockpit state in
 * `returnTo` when this show's home sent it, otherwise the same query without the mode's params.
 */
export function leaveSelectClassesSearch(
  previous: URLSearchParams,
  showId: string
): URLSearchParams {
  const back = resolveShowDeskReturn(previous.get('returnTo'), showId);
  if (back) return new URL(back.href, 'https://myk9.internal').searchParams;
  const params = new URLSearchParams(previous);
  // Only the mode's own params: `focus` and `filter` are the schedule's, so the focused class
  // and the filter stay as they were.
  for (const key of ['select', 'returnTo', 'trialId']) params.delete(key);
  return params;
}

/**
 * Where a Select classes link asked to land (MYK9-1324): its `focus` class, else its `trialId`.
 * The cockpit reads it as the anchor, so the trial opens and the row scrolls into view; it
 * ticks nothing.
 */
export function selectClassesAnchor(params: URLSearchParams): string | undefined {
  if (params.get('select') !== SELECT_CLASSES) return undefined;
  return params.get('focus') || params.get('trialId') || undefined;
}
