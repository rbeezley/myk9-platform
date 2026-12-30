/**
 * Pure derivation for the ringside staff dog finder (MYK9-1509): one row per
 * dog across the show's classes, built from already-replicated entry rows so it
 * works offline. Staff only; the exhibitor's own-dogs view is a separate surface.
 *
 * @module at-show/staffDogIndex
 */
import { isResultFinal } from '@myk9/core';
import type { ReplicatedEntry } from '@/services/replication';
import {
  isExpectedEntry,
  isNotYetInClass,
  isPulledEntry,
} from '@/features/_shared/entryAccounting';
import { resolveEntryArmband, type ShowArmbandMaps } from '@/features/_shared/entryArmband';
import { notRunningLabel, type ClaimState } from '@myk9/ringside/run-queue';
import { issuedArmband } from '@myk9/ringside';
import { armbandOrderKey } from '../../../../../supabase/functions/_shared/runOrder';
import { transformEntry } from './atShowDataAdapter';

/** What the page needs to know about a class an entry sits in. */
export interface StaffDogClassInfo {
  className: string;
  /** Route target the class picker uses: this class's id, or the A/B pair's ids when run together. */
  classIds: readonly string[];
  resultsReleasedAt: string | null;
  /** Judge initials; with posting, the result is final rather than preliminary (MYK9-2709). */
  judgeSignedOffAt: string | null;
  trialLabel: string | null;
}

/** One dog-in-one-class row. */
export interface StaffDogClassEntry {
  entryId: string;
  classId: string | null;
  /** Class ids for the entry-list link: the pair when the class runs combined. */
  routeClassIds: readonly string[];
  className: string;
  trialLabel: string | null;
  checkInStatus: string;
  /** Pulled, Withdrawn, Absent or Moved when the dog is not running; null when it is running. */
  notRunningWord?: string | null | undefined;
  isPulled: boolean;
  /** The source row of a move-up: shown as Moved, never offered a check-in. */
  isMoved: boolean;
  isScored: boolean;
  resultText: string | null;
  searchTime: string | null;
  /** UKC element time in seconds; null when the run has none. */
  elementTime?: string | null | undefined;
  faultCount: number | null;
  placement: number | null;
  /** Posted and initialled by the judge: no longer preliminary (MYK9-2709). */
  resultsFinal: boolean;
  /** Place in the ringside waiting queue (exhibitor view only; null/absent when not waiting). */
  runPosition?: number | null | undefined;
  /** The server's claim state for `runPosition` (MYK9-1969): paper is a position only. */
  runClaimState?: ClaimState | null | undefined;
}

export interface StaffDog {
  /** Dog id, else `armband:<n>`, else `entry:<id>`; the dog page's route key. */
  key: string;
  dogName: string;
  breed: string;
  handler: string;
  /** The armband as issued (`12`, `12A`), so a suffixed one can be favorited. */
  armband: string | null;
  entries: StaffDogClassEntry[];
}

export type StaffDogSort = 'armband' | 'dog' | 'handler';
export type StaffDogTab = 'all' | 'favorites';

function dogKeyOf(entry: ReplicatedEntry): string {
  if (entry.dogId) return entry.dogId;
  if (entry.armband) return `armband:${entry.armband}`;
  return `entry:${entry.id}`;
}

function lifecycleOf(entry: ReplicatedEntry): string {
  return (entry.entryStatus ?? entry.status ?? '').trim().toLowerCase();
}

/**
 * Entries the dog is not expected to run are left off the dog page, except a moved one:
 * a move-up leaves the SOURCE row live as `moved`, and staff should see where the dog went.
 */
function listedEntry(entry: ReplicatedEntry): boolean {
  if ((entry.deletedAt ?? (entry as { deleted_at?: string | null }).deleted_at) != null) {
    return false;
  }
  // A lookup, not a run list: an unpaid offer or wait-listed dog (MYK9-3733, MYK9-3748) is still found.
  return isExpectedEntry(entry) || isNotYetInClass(entry) || lifecycleOf(entry) === 'moved';
}

/** Group the show's live entries by dog. Class info comes from the class list. */
export function buildStaffDogs(
  entries: readonly ReplicatedEntry[],
  classesById: ReadonlyMap<string, StaffDogClassInfo>,
  armbandMaps: ShowArmbandMaps
): StaffDog[] {
  const byDog = new Map<string, StaffDog>();
  for (const stored of entries) {
    if (!listedEntry(stored)) continue;
    // The entry column can be empty while the show's armbands table still holds
    // the number (MYK9-976); resolve it the way the class entry list does.
    const armband = resolveEntryArmband(stored, armbandMaps);
    const re = armband ? { ...stored, armband } : stored;
    const classInfo = re.classId ? (classesById.get(re.classId) ?? null) : null;
    const view = transformEntry(re, null);
    const key = dogKeyOf(re);
    let dog = byDog.get(key);
    if (!dog) {
      dog = {
        key,
        dogName: view.callName,
        breed: view.breed,
        handler: view.handler,
        armband: issuedArmband(view)?.trim() || null,
        entries: [],
      };
      byDog.set(key, dog);
    } else if (dog.armband == null && issuedArmband(view)?.trim()) {
      // The first row may have no number while a later entry of the same dog has one.
      dog.armband = issuedArmband(view)?.trim() || null;
    }
    const pulled = isPulledEntry(re);
    const isMoved = lifecycleOf(re) === 'moved';
    // The shared not-running word (MYK9-1940), so a withdrawn dog reads Withdrawn, never Pulled.
    const checkInStatus = view.status;
    const notRunningWord = view.notRunningReason ? notRunningLabel(view.notRunningReason) : null;
    dog.entries.push({
      entryId: re.id,
      classId: re.classId ?? null,
      routeClassIds: classInfo?.classIds ?? (re.classId ? [re.classId] : []),
      className: classInfo?.className ?? 'Class not on this device yet',
      trialLabel: classInfo?.trialLabel ?? null,
      checkInStatus,
      notRunningWord,
      isPulled: pulled,
      isMoved,
      isScored: view.isScored,
      resultText: view.resultText ?? null,
      searchTime: view.searchTime ?? null,
      elementTime: view.elementTime ?? null,
      faultCount: view.faultCount ?? null,
      // An unresolved ribbon tie has no decided place until the coin flip is recorded (MYK9-2803).
      placement:
        (re.placementTie ?? re.placement_tie) === 'unresolved' ? null : (view.placement ?? null),
      resultsFinal: isResultFinal(classInfo?.resultsReleasedAt, classInfo?.judgeSignedOffAt),
    });
  }
  return [...byDog.values()];
}

function matches(dog: StaffDog, needle: string): boolean {
  if (!needle) return true;
  return [dog.dogName, dog.breed, dog.handler, dog.armband ?? ''].some(field =>
    field.toLowerCase().includes(needle)
  );
}

/** Tab, then search (dog, breed, handler, armband). */
export function filterStaffDogs(
  dogs: readonly StaffDog[],
  options: { tab: StaffDogTab; query: string; favoriteArmbands: ReadonlySet<string> }
): StaffDog[] {
  const needle = options.query.trim().toLowerCase();
  return dogs.filter(
    dog =>
      (options.tab === 'all' ||
        (dog.armband != null && options.favoriteArmbands.has(dog.armband))) &&
      matches(dog, needle)
  );
}

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** A dog with no armband sorts last by armband; ties fall back to the dog's name. */
export function sortStaffDogs(dogs: readonly StaffDog[], sort: StaffDogSort): StaffDog[] {
  const rank = (dog: StaffDog) => armbandOrderKey(dog.armband) ?? Number.POSITIVE_INFINITY;
  return [...dogs].sort((a, b) => {
    const primary =
      sort === 'armband'
        ? rank(a) === rank(b)
          ? 0
          : rank(a) - rank(b)
        : sort === 'dog'
          ? byText(a.dogName, b.dogName)
          : byText(a.handler, b.handler);
    return primary || byText(a.dogName, b.dogName);
  });
}

export function formatDogCount(shown: number, total: number): string {
  return `${shown} of ${total} ${total === 1 ? 'dog' : 'dogs'}`;
}
