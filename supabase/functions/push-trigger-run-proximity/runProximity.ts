/**
 * runProximity: who gets a run-proximity alert, and the words it carries.
 *
 * The place-in-line RULE is not here. It lives in SQL, in
 * `public.entry_queue_places_for_classes(p_class_ids)` (MYK9-1578, MYK9-1969,
 * MYK9-2391), the one function behind Ringside's `get_my_entry_queue_places`.
 * This file only turns the places that function returns into recipients, so the
 * push says the SAME number the entry-list pill shows (MYK9-2519). It does not
 * filter, order or count the queue: an entry the function returns no row for
 * (in the ring, scored, pulled, withdrawn, Pending, or with no run order) has no
 * place and gets no place-based alert.
 *
 * INTENT (user decision 2026-06-11): the in-ring dog is NOT part of the waiting
 * queue, so "You're next" (dogsAhead 0) shows while a dog is still running. The
 * SQL function enforces it; `dogsAhead` is `place - 1`.
 */

/** The columns this function needs from an entry row to name and match a watcher. */
export interface ProximityEntryRow {
  id: string;
  dog_id: string;
  /** `entries.armband` is text in the database; `dog_favorites.armband` is an integer. */
  armband: string | null;
}

/** Largest value `dog_favorites.armband` (a Postgres integer) can hold. */
const MAX_FAVORITE_ARMBAND = 2147483647;

/**
 * Entry armband text as a number, so it compares with `dog_favorites.armband` (integer).
 * Null for a missing, non-numeric or out-of-range armband, which can then match no favorite.
 * Used for favorite lookup only: alert copy keeps the armband text as the entry shows it.
 */
export function parseEntryArmband(armband: string | number | null | undefined): number | null {
  if (armband === null || armband === undefined) return null;
  const text = String(armband).trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 && value <= MAX_FAVORITE_ARMBAND ? value : null;
}

/** One row of `entry_queue_places_for_classes`. `place` is 1-based. */
export interface QueuePlaceRow {
  entry_id: string;
  place: number;
}

export interface PendingEntry {
  entryId: string;
  dogId: string;
  /** The entry's armband text, kept as displayed for alert copy. */
  armband: string | null;
  /** Integer form for matching `dog_favorites.armband`; null when not a valid integer. */
  favoriteArmband: number | null;
  /** The server's place minus one: 0 = next to run. */
  dogsAhead: number;
}

/**
 * The volume guard: alert only on the transition INTO the ring.
 *
 * A re-save of an already-in-ring entry must not re-alert the whole queue.
 * That was merely noisy while push was the only channel; with SMS attached a
 * re-alert regression can exhaust a Low Volume Mixed campaign's ~2,000
 * messages/day brand-wide cap (MYK9-190) and cost real money, so the guard is
 * extracted here to keep it covered by tests.
 */
export function shouldAlertOnTransition(
  record: { check_in_status: string | null },
  oldRecord: { check_in_status: string | null }
): boolean {
  return record.check_in_status === 'in-ring' && oldRecord.check_in_status !== 'in-ring';
}

/**
 * The entries that have a place in line, each with the dogs-ahead count the
 * server's place implies (`place - 1`). An entry with no returned place is left
 * out, so it can never be a recipient.
 */
export function pendingFromPlaces(
  entries: readonly ProximityEntryRow[],
  places: readonly QueuePlaceRow[]
): PendingEntry[] {
  const placeByEntryId = new Map(places.map(row => [row.entry_id, row.place]));
  const pending: PendingEntry[] = [];
  for (const entry of entries) {
    const place = placeByEntryId.get(entry.id);
    if (place === undefined) continue;
    pending.push({
      entryId: entry.id,
      dogId: entry.dog_id,
      armband: entry.armband,
      favoriteArmband: parseEntryArmband(entry.armband),
      dogsAhead: place - 1,
    });
  }
  return pending;
}

/**
 * Message text for a proximity push. Mirrors buildYourTurnPayload in
 * packages/notifications so the wording is identical on both paths.
 */
export function buildProximityPayload(input: {
  dogName: string;
  className: string;
  dogsAhead: number;
  armband: string | number | null;
  ringNumber?: number | null;
}): {
  type: 'your_turn';
  title: string;
  body: string;
  priority: 'urgent';
  data: Record<string, unknown>;
} {
  const isNext = input.dogsAhead <= 0;
  const ringSuffix = input.ringNumber ? ` (Ring ${input.ringNumber})` : '';

  return {
    type: 'your_turn',
    title: isNext
      ? `${input.dogName} — You're up!`
      : `${input.dogName} — ${input.dogsAhead} dogs away`,
    body: isNext
      ? `Your turn in ${input.className}${ringSuffix}`
      : `${input.dogsAhead} dogs ahead in ${input.className}${ringSuffix}`,
    priority: 'urgent',
    data: {
      dogName: input.dogName,
      className: input.className,
      dogsAhead: input.dogsAhead,
      armband: input.armband,
      ringNumber: input.ringNumber ?? null,
    },
  };
}

export interface ProximityRecipient {
  authUserId: string;
  entryId: string;
  dogsAhead: number;
}

export interface WatcherRow {
  /** auth.users id to push to. */
  authUserId: string;
  /** Dogs this account owns / handles. */
  dogIds: ReadonlySet<string>;
  /** Armbands this account favorited at this show. */
  favoriteArmbands: ReadonlySet<number>;
  /** Per-user threshold from notification_preferences.lead_dogs. */
  leadDogs: number;
}

/** An entry row as the queue read returns it, with the accounts attached to the dog. */
export type WatchableEntryRow = ProximityEntryRow & {
  dog?: {
    call_name?: string | null;
    owner?: { auth_user_id?: string | null } | null;
    co_owner?: { auth_user_id?: string | null } | null;
  } | null;
  handler?: { auth_user_id?: string | null } | null;
};

/**
 * The dogs each account owns, co-owns or handles, counting only entries that hold a place in
 * line. The read also returns withdrawn and scratched rows, and a dog can be re-entered in the
 * same class with a new handler: matching by dog id from every row would send the former
 * handler the new entry's alert (MYK9-2519 review).
 */
export function watcherDogIdsByAuthUser(
  entryRows: readonly WatchableEntryRow[],
  pending: readonly PendingEntry[]
): Map<string, Set<string>> {
  const placed = new Set(pending.map(entry => entry.entryId));
  const dogIdsByAuthUser = new Map<string, Set<string>>();
  for (const entry of entryRows) {
    if (!placed.has(entry.id)) continue;
    for (const authUserId of [
      entry.dog?.owner?.auth_user_id,
      entry.dog?.co_owner?.auth_user_id,
      entry.handler?.auth_user_id,
    ]) {
      if (!authUserId) continue;
      const dogIds = dogIdsByAuthUser.get(authUserId) ?? new Set<string>();
      dogIds.add(entry.dog_id);
      dogIdsByAuthUser.set(authUserId, dogIds);
    }
  }
  return dogIdsByAuthUser;
}

/**
 * Resolve who to push, honouring each watcher's OWN lead-dogs threshold — the
 * client monitor applied one global value because it only ever ran for one
 * account; server-side, thresholds differ per user.
 *
 * One notification per (user, entry): a dog that is both owned and favorited
 * does not double up.
 */
export function resolveRecipients(
  pending: readonly PendingEntry[],
  watchers: readonly WatcherRow[]
): ProximityRecipient[] {
  const recipients: ProximityRecipient[] = [];

  for (const watcher of watchers) {
    const seen = new Set<string>();
    for (const entry of pending) {
      if (entry.dogsAhead >= watcher.leadDogs) continue;
      if (seen.has(entry.entryId)) continue;

      const watched =
        watcher.dogIds.has(entry.dogId) ||
        (entry.favoriteArmband !== null && watcher.favoriteArmbands.has(entry.favoriteArmband));
      if (!watched) continue;

      seen.add(entry.entryId);
      recipients.push({
        authUserId: watcher.authUserId,
        entryId: entry.entryId,
        dogsAhead: entry.dogsAhead,
      });
    }
  }

  return recipients;
}
