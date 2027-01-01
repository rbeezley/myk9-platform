/**
 * MYK9-3130: works out the placements a laptop shows for a class that still holds a score the
 * server has not seen (or whose answer has not been compared yet). Pure: the caller loads the
 * entries and puts the answer on whatever shape it reads.
 *
 * A class is placed here when, with no connection, it holds a score not yet sent, when it holds a
 * coin flip not yet sent, or when it has a snapshot waiting to be compared with the server. In any other case the server's placements are left alone. Like the server, a class is placed only
 * once every dog it still owes a run is accounted for (`refresh_class_scoring_state`); before
 * that its placements are cleared.
 */
import { isAccountedFor, isExpectedEntry } from '@/features/_shared/entryAccounting';
import { isRibbonHeld, rankClass, type PlacementInput } from './placementRule';
import {
  type ClassSnapshot,
  type LocalPlacementState,
  type StoredTie,
} from './localPlacementStore';
import type { QueuedCoinFlip } from './queuedCoinFlips';

/** What the overlay reads of one entry. */
export interface OverlayEntry {
  id: string;
  classId: string | null;
  armband: string | null;
  /** The dog's name for notices. */
  dogName: string;
  className: string;
  /** A timed discipline never ranks a Qualified with no time. */
  timed: boolean;
  /**
   * False when the class, trial or show this entry ranks under could not be read on this device:
   * the ranking rule is then unknown, and the class is not placed here at all.
   */
  ruleKnown: boolean;
  entryStatus?: string | undefined;
  checkInStatus?: string | undefined;
  isScored?: boolean | undefined;
  resultStatus?: string | undefined;
  faults: number | null;
  points: number | null;
  time: number | null;
  /** The coin flip order the replica already holds. */
  tiebreak: number | null;
}

export interface OverlayContext {
  /** Ids of entries holding a local write the server has not acknowledged. */
  unsyncedIds: ReadonlySet<string>;
  offline: boolean;
  isNationals: boolean;
  state: LocalPlacementState;
  /**
   * Coin flips saved on this device and not yet sent, oldest first (MYK9-3163). `null` when the
   * queue could not be read: any class a flip could change (one holding unsent work, a snapshot or
   * a recorded flip, which may have a correction waiting) shows no placements and records nothing.
   */
  queuedFlips: readonly QueuedCoinFlip[] | null;
}

export interface LocalPlacement {
  placement: number | null;
  tie: StoredTie;
  tiebreak: number | null;
}

export interface OverlayResult {
  /** The placements to show, for the entries of every overlaid class. */
  placements: Map<string, LocalPlacement>;
  /**
   * What the laptop showed for a class with unsent work (a score, or a coin flip), to compare with the server after
   * reconnecting. A class shown only because a snapshot is waiting is not here: its snapshot
   * must keep what the laptop showed.
   */
  snapshots: Record<string, ClassSnapshot>;
}

/**
 * The server places a class only once every dog that still owes a run is accounted for
 * (`refresh_class_scoring_state`); the two predicates are the app's copies of its counts.
 */
function isClassComplete(members: readonly OverlayEntry[]): boolean {
  const expected = members.filter(isExpectedEntry);
  return expected.length > 0 && expected.every(isAccountedFor);
}

function toInput(entry: OverlayEntry): PlacementInput {
  return {
    id: entry.id,
    status: entry.resultStatus ?? null,
    scored: entry.isScored ?? null,
    held: isRibbonHeld(entry.checkInStatus, entry.entryStatus),
    faults: entry.faults,
    points: entry.points,
    time: entry.time,
    tiebreak: entry.tiebreak,
  };
}

export function applyLocalPlacements(
  entries: readonly OverlayEntry[],
  context: OverlayContext
): OverlayResult {
  const byClass = new Map<string, OverlayEntry[]>();
  for (const entry of entries) {
    if (!entry.classId) continue;
    const list = byClass.get(entry.classId) ?? [];
    list.push(entry);
    byClass.set(entry.classId, list);
  }

  // A later flip of the same tie replaces an earlier one.
  const flipped = new Map<string, number>();
  for (const flip of context.queuedFlips ?? []) {
    flip.order.forEach((entryId, index) => flipped.set(entryId, index + 1));
  }
  const flippedClasses = new Set(context.queuedFlips?.map(flip => flip.classId));

  const placements = new Map<string, LocalPlacement>();
  const snapshots: Record<string, ClassSnapshot> = {};
  for (const [classId, members] of byClass) {
    const holdsUnsent = context.offline && members.some(m => context.unsyncedIds.has(m.id));
    // With the queue unread, a recorded flip may have a correction waiting behind it.
    const holdsFlip =
      context.queuedFlips === null
        ? members.some(m => m.tiebreak !== null)
        : flippedClasses.has(classId);
    const waiting = Boolean(context.state.snapshots[classId]);
    if (!holdsUnsent && !holdsFlip && !waiting) continue;
    if (context.queuedFlips === null || members.some(m => !m.ruleKnown)) {
      // The ranking rule or the saved flips could not be read here: show no placements rather
      // than old winners, and record nothing as shown.
      for (const member of members) {
        placements.set(member.id, { placement: null, tie: null, tiebreak: null });
      }
      continue;
    }

    const inputs = new Map(
      members.map(m => [m.id, toInput({ ...m, tiebreak: flipped.get(m.id) ?? m.tiebreak })])
    );
    const complete = isClassComplete(members);
    const ranked = complete
      ? rankClass([...inputs.values()], {
          isNationals: context.isNationals,
          timed: members[0]?.timed === true,
        })
      : null;

    const snapshot: ClassSnapshot = {
      classId,
      className: members[0]?.className ?? 'this class',
      entries: {},
    };
    for (const member of members) {
      const result = ranked?.get(member.id) ?? { placement: null, tie: null };
      placements.set(member.id, {
        placement: result.placement,
        tie: result.tie,
        tiebreak: inputs.get(member.id)?.tiebreak ?? null,
      });
      snapshot.entries[member.id] = {
        placement: result.placement,
        tie: result.tie,
        label: member.armband ? `Armband ${member.armband}, ${member.dogName}` : member.dogName,
      };
    }
    // What the laptop showed while it was offline. Once connected the snapshot is frozen: a later
    // pass must compare against what may already be printed, not against a newer answer. A class
    // holding an unsent flip gets one if it has none, so posting waits for the flip.
    // Only placements the laptop actually produced can have been shown or printed; a class still
    // incomplete has nothing to compare, and an earlier snapshot is left as it is.
    const shown = context.offline ? holdsUnsent || holdsFlip : holdsFlip && !waiting;
    if (shown && ranked) snapshots[classId] = snapshot;
  }
  return { placements, snapshots };
}
