import type { ReportDbEntry } from '@/lib/reports/types';
import { loadEntryHandlerJuniorFlags } from '@/services/database/users/juniorHandlerProfiles';
import { applyDogRegistrations, fetchDogRegistrations } from './attachDogRegistrations';
import { applyCatalogDogProfiles, fetchCatalogDogProfiles } from './reportCatalogHydration';
import type { ReportHydrationCache } from './reportHydrationCache';

export interface HydratedReportEntries {
  entries: ReportDbEntry[];
  registrationsReadComplete: boolean;
  /** MYK9-1009: false when the owner address / date of birth read did not complete. */
  catalogProfilesReadComplete: boolean;
}

/**
 * MYK9-570 / MYK9-664: hydrate each entry with its handler's name and the
 * junior flag that entry recorded at creation for THAT entry's trial.
 *
 * The replica carries `entries.handler_id` but nothing from `people`, so the
 * catalog cannot know whether a handler is a junior without asking. The date of
 * birth itself never reaches this client (MYK9-664): the database returns the
 * stored per-entry flag, and only for shows the caller manages. The replica does
 * not carry `entries.handler_is_junior` on purpose: the column has no grant (the
 * entries views would show it to exhibitors too), and the name check below needs
 * an online `people` read anyway. Deliberately ANCILLARY — a
 * failed read leaves `handler_person` undefined, which the mapper reads as
 * "unknown", so the catalog prints without junior marks instead of refusing to
 * print.
 */
type HandlerJuniorRead = Awaited<ReturnType<typeof loadEntryHandlerJuniorFlags>>;

/** The network half: keyed on each entry's own id and handler id, so it needs nothing from the other lookups. */
async function fetchHandlerJuniorProfiles(
  entries: ReportDbEntry[],
  cache?: ReportHydrationCache | undefined
): Promise<HandlerJuniorRead | null> {
  const refs = entries.flatMap(entry => {
    const handlerId = (entry as { handler_id?: string | null }).handler_id;
    return handlerId && entry.id ? [{ entryId: entry.id, handlerId }] : [];
  });
  if (refs.length === 0) return null;
  if (!cache) return loadEntryHandlerJuniorFlags(refs);
  return cache.read(
    'handlers',
    refs.map(ref => `${ref.entryId}:${ref.handlerId}`),
    () => loadEntryHandlerJuniorFlags(refs),
    read => read.readComplete
  );
}

function applyHandlerJuniorProfiles(
  entries: ReportDbEntry[],
  read: HandlerJuniorRead | null
): ReportDbEntry[] {
  if (!read) return entries;
  const { byEntryId, readComplete } = read;
  // A partial read is NOT a partial answer here. An entry whose handler happened
  // to fall in a failed batch would come back with no `handler_person` and print
  // as an ordinary adult, so the catalog would mark some juniors and silently
  // miss others with nothing on the page to say so. Marking none of them is the
  // honest outcome, and it is what an offline secretary already gets.
  if (!readComplete || byEntryId.size === 0) return entries;

  return entries.map(entry => {
    const profile = entry.id ? byEntryId.get(entry.id) : undefined;
    if (!profile) return entry;
    return {
      ...entry,
      handler_person: {
        first_name: profile.firstName,
        last_name: profile.lastName,
        is_junior: profile.isJunior,
      },
    };
  });
}

/**
 * The hydration hop, exported for its own test. It is the step that turns
 * `entries.handler_id` into `handler_person`, and it is invisible to every
 * catalog test (they all inject `handler_person` directly), so without a handle
 * on it the feature could go inert with the suite still green.
 */
export const hydrateHandlerJuniorProfilesForTest = async (
  entries: ReportDbEntry[]
): Promise<ReportDbEntry[]> =>
  applyHandlerJuniorProfiles(entries, await fetchHandlerJuniorProfiles(entries));

/**
 * THE hydration of report entries: handler junior profile, the AKC catalog's dog profile, then
 * the dog registrations. Reports (`useReportData`) and the class card's print fingerprint
 * (`usePrintedSheetEntries`) both call this one function, so their rows cannot diverge (MYK9-2103).
 *
 * MYK9-2948: the three reads are keyed on the ORIGINAL entries (entry + handler ids, dog ids), so
 * they start together and the wait is the slowest one, not the sum. The results are then applied
 * in the fixed order handler, catalog, registrations, whatever order they resolved in, so the
 * output is identical to the old sequential chain.
 *
 * MYK9-3266: with a `cache` (Reports and Show Desk pass the show's one cache), a re-read reuses
 * the last complete answers instead of asking the server again; `reportHydrationCache` says when.
 */
export async function hydrateReportEntries(
  entries: ReportDbEntry[],
  cache?: ReportHydrationCache | undefined
): Promise<HydratedReportEntries> {
  const [handlerRead, catalogRead, registrationsRead] = await Promise.all([
    fetchHandlerJuniorProfiles(entries, cache),
    fetchCatalogDogProfiles(entries, cache),
    fetchDogRegistrations(entries, cache),
  ]);
  const withHandlerProfiles = applyHandlerJuniorProfiles(entries, handlerRead);
  const { entries: withHandlers, readComplete: catalogProfilesReadComplete } =
    applyCatalogDogProfiles(withHandlerProfiles, catalogRead);
  const { entries: withRegistrations, registrationsReadComplete } = applyDogRegistrations(
    withHandlers,
    registrationsRead
  );

  return { entries: withRegistrations, registrationsReadComplete, catalogProfilesReadComplete };
}
