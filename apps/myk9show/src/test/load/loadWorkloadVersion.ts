import { features } from '@/config/features';

/**
 * Which definition of the reader workload a run used, so a run on a changed harness cannot be
 * read as an app improvement or regression (MYK9-3208).
 *
 * Raise the version whenever a change alters the requests a reader puts on the database or which
 * sessions run in a real browser. History:
 * - `g9-readers-1`: every table download started together, armbands read for every show, one
 *   browser reader per shard whichever kind came first.
 * - `g9-readers-2` (MYK9-3208): four table downloads at a time (the app's limit), exhibitor
 *   armband reads limited to the attended show, one browser reader of each kind per shard.
 *
 * - `g9-readers-3` (MYK9-3335): each exhibitor browser and reader acts as its own load account,
 *   owning two or three dogs, instead of one account owning every dog and all 1,260 entries.
 * - `g9-readers-4` (MYK9-3343): each staff browser acts as its own show's secretary, not show 0's.
 * - `g9-readers-5` (MYK9-3343): the secretary class edit really edits: it changes the class's status
 *   a judge-set class's max time through Class Options, instead of only opening the class page.
 * - `g9-readers-6` (MYK9-3608): seeded rows carry past `updated_at` times spread apart, so a
 *   "what changed" read returns the newest row, not whole tables.
 *
 * Runs on different versions are different workloads: compare them only through the original
 * stress profile, never as a before and after of an app change.
 */
export const LOAD_WORKLOAD_VERSION = 'g9-readers-6';

/**
 * MYK9-3244: the version a run records. A run with the class bundle on (the rehearsal's
 * `class_bundle` input) is a different workload for readers and browsers alike, so it is marked.
 */
export const loadWorkloadVersion = (classBundle: boolean = loadClassBundleOn()): string =>
  classBundle ? `${LOAD_WORKLOAD_VERSION}+class-bundle` : LOAD_WORKLOAD_VERSION;

/**
 * The one effective class bundle setting for readers and every report: the app's flag, or the
 * `VITE_CLASS_BUNDLE` the rehearsal builds the browsers' app with (its `class_bundle` input).
 */
export const loadClassBundleOn = (): boolean =>
  features.classBundle || process.env.VITE_CLASS_BUNDLE === 'true';

/**
 * Where the measured window starts. Virtual readers (and browser sessions) finish their first
 * download before the start barrier, so that initial download is NOT in the measured window; only
 * the polls that follow it are. A cold-start burst is a separate test (MYK9-3203).
 */
export const LOAD_WORKLOAD_PHASE =
  'measured window = polls after the start barrier; initial download happens before it';

/**
 * Behaviour a virtual reader does not model, stated in every report so a pass is not read as
 * covering it. Update with the reader.
 */
export const LOAD_WORKLOAD_KNOWN_GAPS: readonly string[] = [
  'virtual readers join no realtime channels, so event-driven refreshes are absent',
  'virtual staff readers of one show share one identity, so their per-person row scope is not varied',
  'virtual readers never paint; only the browser sample covers client rendering',
];
