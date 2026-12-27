/**
 * "Select classes" on the show home (MYK9-956/957): Class Management in place
 * at `/shows/:id?select=classes`. It replaced Setup → Classes, which replaced
 * the Class Management page (MYK9-924); every link to managing a show's
 * classes is built here.
 */

/** The `select` value that opens Select classes. */
export const SELECT_CLASSES = 'classes';

/**
 * The schedule filter an old Classes view lands on (MYK9-1324). Select classes is a mode of the
 * show home's schedule now, whose filters are not the table's views: only In progress has a
 * match, and every other view opens the whole schedule.
 */
const SCHEDULE_FILTER_FOR_VIEW: Readonly<Record<string, string>> = { in_progress: 'in-progress' };

/** The one mapping both old link shapes go through: an old view id, as a schedule `filter`. */
function scheduleFilterForView(view: string | null | undefined): string | undefined {
  return view ? SCHEDULE_FILTER_FOR_VIEW[view] : undefined;
}

/** The params Select classes owns; leaving it ("Done") clears them. */
export const SELECT_CLASSES_PARAMS = ['view', 'trialId', 'focus'] as const;

interface SelectClassesHrefOptions {
  /** Scope to one trial (`?trialId=`). */
  trialId?: string | undefined;
  /** Scroll to and focus one class (`?focus=`). */
  focusClassId?: string | undefined;
  /** Open the schedule grouped by judge (MYK9-3662). */
  groupBy?: 'judge' | undefined;
}

/**
 * Where "manage this show's classes" lives. `view` is an old Classes view id; it becomes the
 * schedule's `filter` when one matches.
 */
export function getSelectClassesHref(
  showId: string,
  view?: string,
  options: SelectClassesHrefOptions = {}
): string {
  const params = new URLSearchParams({ select: SELECT_CLASSES });
  const filter = scheduleFilterForView(view);
  if (filter) params.set('filter', filter);
  if (options.trialId) params.set('trialId', options.trialId);
  if (options.focusClassId) params.set('focus', options.focusClassId);
  if (options.groupBy) params.set('group', options.groupBy);
  return `/shows/${encodeURIComponent(showId)}?${params.toString()}`;
}

/**
 * The show home's query for a URL that used to point at the retired Setup tab
 * (MYK9-957). `?section=classes` opens Select classes and keeps its view,
 * trial and focus; Trials and Show Map land on the home, dropping the
 * Classes-only params that would mean something else there, and `returnTo`
 * (Select classes' Done restores it; the home itself has no use for it).
 */
export function legacySetupToHomeSearch(search: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(search);
  const section = params.get('section');
  params.delete('section');
  if (section === 'classes') {
    params.set('select', SELECT_CLASSES);
    // The old Classes `view` is not a schedule param; carry what it meant as the filter.
    const filter = scheduleFilterForView(params.get('view'));
    params.delete('view');
    if (filter) params.set('filter', filter);
  } else {
    params.delete('returnTo');
    for (const key of SELECT_CLASSES_PARAMS) params.delete(key);
  }
  return params;
}
