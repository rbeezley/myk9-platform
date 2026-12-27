import type { ReportDbEntry } from '@/lib/reports/types';
import { loadEntryHandlerJuniorFlags } from '@/services/database/users/juniorHandlerProfiles';
import { applyDogRegistrations, fetchDogRegistrations } from './attachDogRegistrations';
import { applyCatalogDogProfiles, fetchCatalogDogProfiles } from './reportCatalogHydration';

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

export interface ReportHydrationOptions {
  /** MYK9-3646: also read the JH # the AKC results catalog prints. */
  catalogNumbers?: boolean;
}

/** The network half: keyed on each entry's own id and handler id, so it needs nothing from the other lookups. */
async function fetchHandlerJuniorProfiles(
  entries: ReportDbEntry[],
  options?: ReportHydrationOptions
): Promise<HandlerJuniorRead | null> {
  const refs = entries.flatMap(entry => {
    const handlerId = (entry as { handler_id?: string | null }).handler_id;
    return handlerId && entry.id ? [{ entryId: entry.id, handlerId }] : [];
  });
  if (refs.length === 0) return null;
  return loadEntryHandlerJuniorFlags(refs, options);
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
        ...(profile.juniorNumber ? { junior_number: profile.juniorNumber } : {}),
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
  entries: ReportDbEntry[],
  options?: ReportHydrationOptions
): Promise<ReportDbEntry[]> =>
  applyHandlerJuniorProfiles(entries, await fetchHandlerJuniorProfiles(entries, options));

/** The network half of the hydration: the three reads, keyed on the entries' own ids. */
export interface ReportHydrationReads {
  handlerRead: HandlerJuniorRead | null;
  catalogRead: Awaited<ReturnType<typeof fetchCatalogDogProfiles>>;
  registrationsRead: Awaited<ReturnType<typeof fetchDogRegistrations>>;
}

/**
 * MYK9-2948: the three reads are keyed on the ORIGINAL entries (entry + handler ids, dog ids), so
 * they start together and the wait is the slowest one, not the sum.
 */
export async function fetchReportHydration(
  entries: ReportDbEntry[],
  options?: ReportHydrationOptions
): Promise<ReportHydrationReads> {
  const [handlerRead, catalogRead, registrationsRead] = await Promise.all([
    fetchHandlerJuniorProfiles(entries, options),
    fetchCatalogDogProfiles(entries),
    fetchDogRegistrations(entries),
  ]);
  return { handlerRead, catalogRead, registrationsRead };
}

/**
 * The pure half: apply finished reads in the fixed order handler, catalog, registrations, whatever
 * order they resolved in, so the output is identical to the old sequential chain. Reads taken for
 * a SUPERSET of `entries` apply the same way (each is looked up by entry id or dog id).
 */
export function applyReportHydration(
  entries: ReportDbEntry[],
  reads: ReportHydrationReads
): HydratedReportEntries {
  const withHandlerProfiles = applyHandlerJuniorProfiles(entries, reads.handlerRead);
  const { entries: withHandlers, readComplete: catalogProfilesReadComplete } =
    applyCatalogDogProfiles(withHandlerProfiles, reads.catalogRead);
  const { entries: withRegistrations, registrationsReadComplete } = applyDogRegistrations(
    withHandlers,
    reads.registrationsRead
  );
  return { entries: withRegistrations, registrationsReadComplete, catalogProfilesReadComplete };
}

/**
 * THE hydration of report entries: handler junior profile, the AKC catalog's dog profile, then
 * the dog registrations. Reports (`useReportData`) runs it on every read; the class card's print
 * fingerprint (`usePrintedSheetEntries`) runs the same two halves, holding the network half in its
 * own query so a score does not re-ask for people and dogs (MYK9-3266). Same functions, so their
 * rows cannot diverge (MYK9-2103).
 */
export async function hydrateReportEntries(
  entries: ReportDbEntry[],
  options?: ReportHydrationOptions
): Promise<HydratedReportEntries> {
  return applyReportHydration(entries, await fetchReportHydration(entries, options));
}
