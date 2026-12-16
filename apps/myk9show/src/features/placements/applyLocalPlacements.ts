/**
 * MYK9-3130: puts the placements a laptop worked out itself onto the entries the secretary sees,
 * for a class that still holds a score the server has not seen (or whose answer has not been
 * compared yet). Everything Show Desk, Results, the result labels and the printed results sheet
 * show comes from the entries read this runs on, so one place covers them all.
 *
 * A class is overlaid when, with no connection, it holds a score not yet sent; or it has a
 * coin flip waiting to be sent; or it has a snapshot waiting to be compared with the server. In any
 * other case the server's placements are shown untouched.
 */
import { isTimedTrialType, rankClass, type PlacementInput } from './placementRule';
import {
  scoreSignature,
  type ClassSnapshot,
  type LocalPlacementState,
  type PendingFlip,
} from './localPlacementStore';

/** The columns of a secretary entry the overlay reads and replaces. */
export interface OverlayEntry {
  id: string;
  class_id: string | null;
  armband: string | null;
  is_scored: boolean | null;
  result_status: string | null;
  total_faults: number | null;
  points_earned?: number | null;
  search_time_seconds: number | null;
  placement_tiebreak?: number | null;
  final_placement: number | null;
  placement_tie?: string | null;
  trial?: { trial_type: string | null } | null;
  class?: { name?: string | null } | null;
  dog?: { name?: string | null; call_name?: string | null } | null;
}

export interface OverlayContext {
  /** Ids of entries holding a local write the server has not acknowledged. */
  unsyncedIds: ReadonlySet<string>;
  offline: boolean;
  isNationals: boolean;
  state: LocalPlacementState;
}

export interface OverlayResult<T> {
  entries: T[];
  /** The placements shown for each overlaid class, to be kept until the server answers. */
  snapshots: Record<string, ClassSnapshot>;
}

function toInput(entry: OverlayEntry, tiebreak: number | null): PlacementInput {
  return {
    id: entry.id,
    status: entry.result_status,
    scored: entry.is_scored,
    faults: entry.total_faults,
    points: entry.points_earned ?? null,
    time: entry.search_time_seconds,
    tiebreak,
  };
}

/** The flip orders that still describe the scores on the device, as entry id to 1-based rank. */
function validFlipRanks(
  flip: PendingFlip | undefined,
  inputs: ReadonlyMap<string, PlacementInput>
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

function dogLabel(entry: OverlayEntry): string {
  const dog = entry.dog?.call_name || entry.dog?.name || 'Unknown dog';
  return entry.armband ? `Armband ${entry.armband}, ${dog}` : dog;
}

export function applyLocalPlacements<T extends OverlayEntry>(
  entries: readonly T[],
  context: OverlayContext
): OverlayResult<T> {
  const byClass = new Map<string, T[]>();
  for (const entry of entries) {
    if (!entry.class_id) continue;
    const list = byClass.get(entry.class_id) ?? [];
    list.push(entry);
    byClass.set(entry.class_id, list);
  }

  const replaced = new Map<string, T>();
  const snapshots: Record<string, ClassSnapshot> = {};
  for (const [classId, members] of byClass) {
    const flip = context.state.flips.find(f => f.classId === classId);
    const holdsUnsent = context.offline && members.some(m => context.unsyncedIds.has(m.id));
    if (!holdsUnsent && !flip && !context.state.snapshots[classId]) continue;

    const inputs = new Map(members.map(m => [m.id, toInput(m, m.placement_tiebreak ?? null)]));
    for (const [id, rank] of validFlipRanks(flip, inputs)) {
      const input = inputs.get(id);
      if (input) input.tiebreak = rank;
    }
    const placed = rankClass([...inputs.values()], {
      isNationals: context.isNationals,
      timed: isTimedTrialType(members[0]?.trial?.trial_type),
    });
    const snapshot: ClassSnapshot = {
      classId,
      className: members[0]?.class?.name ?? flip?.className ?? 'this class',
      entries: {},
    };
    for (const member of members) {
      const result = placed.get(member.id) ?? { placement: null, tie: null };
      replaced.set(member.id, {
        ...member,
        final_placement: result.placement,
        placement_tie: result.tie,
        placement_tiebreak: inputs.get(member.id)?.tiebreak ?? null,
      });
      snapshot.entries[member.id] = {
        placement: result.placement,
        tie: result.tie,
        label: dogLabel(member),
      };
    }
    snapshots[classId] = snapshot;
  }
  return { entries: entries.map(entry => replaced.get(entry.id) ?? entry), snapshots };
}
