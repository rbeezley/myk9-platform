/**
 * MYK9-3130: works out the placements a laptop shows for a class that still holds a score the
 * server has not seen (or whose answer has not been compared yet). Pure: the caller loads the
 * entries and puts the answer on whatever shape it reads.
 *
 * A class is placed here when, with no connection, it holds a score not yet sent; or it has a
 * coin flip waiting to be sent; or it has a snapshot waiting to be compared with the server. In
 * any other case the server's placements are left alone. Like the server, a class is placed only
 * once every dog it still owes a run is accounted for (`refresh_class_scoring_state`); before
 * that its placements are cleared.
 */
import { isAccountedFor, isExpectedEntry } from '@/features/_shared/entryAccounting';
import { rankClass, type PlacementInput } from './placementRule';
import {
  scoreSignature,
  type ClassSnapshot,
  type LocalPlacementState,
  type PendingFlip,
  type StoredTie,
} from './localPlacementStore';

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
   * What the laptop showed for a class with unsent work, to compare with the server after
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
    faults: entry.faults,
    points: entry.points,
    time: entry.time,
    tiebreak: entry.tiebreak,
  };
}

/** The flip orders that still describe the scores on the device, as entry id to 1-based rank. */
export function validFlipRanks(
  flip: PendingFlip | undefined,
  inputs: ReadonlyMap<string, Pick<PlacementInput, 'faults' | 'points' | 'time'>>
): Map<string, number> {
  const ranks = new Map<string, number>();
  for (const order of flip?.orders ?? []) {
    const stillThere = order.entryIds.every(id => {
      const input = inputs.get(id);
      return input !== undefined && scoreSignature(input) === order.scores[id];
    });
    if (!stillThere) continue;
    order.entryIds.forEach((id, index) => ranks.set(id, index + 1));
  }
  return ranks;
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

  const placements = new Map<string, LocalPlacement>();
  const snapshots: Record<string, ClassSnapshot> = {};
  for (const [classId, members] of byClass) {
    const flip = context.state.flips.find(f => f.classId === classId);
    const holdsUnsent = context.offline && members.some(m => context.unsyncedIds.has(m.id));
    const waiting = Boolean(context.state.snapshots[classId]);
    if (!holdsUnsent && !flip && !waiting) continue;
    if (members.some(m => !m.ruleKnown)) {
      // The ranking rule could not be read here: show no placements rather than old winners.
      for (const member of members) {
        placements.set(member.id, { placement: null, tie: null, tiebreak: null });
      }
      continue;
    }

    const inputs = new Map(members.map(m => [m.id, toInput(m)]));
    for (const [id, rank] of validFlipRanks(flip, inputs)) {
      const input = inputs.get(id);
      if (input) input.tiebreak = rank;
    }
    const complete = isClassComplete(members);
    const ranked = complete
      ? rankClass([...inputs.values()], {
          isNationals: context.isNationals,
          timed: members[0]?.timed === true,
        })
      : null;

    const snapshot: ClassSnapshot = {
      classId,
      className: members[0]?.className ?? flip?.className ?? 'this class',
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
    // pass must compare against what may already be printed, not against a newer answer.
    if (context.offline && (holdsUnsent || flip)) snapshots[classId] = snapshot;
  }
  return { placements, snapshots };
}
