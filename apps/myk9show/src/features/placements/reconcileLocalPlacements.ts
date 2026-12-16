/**
 * MYK9-3130: after reconnecting, send the coin flips this laptop recorded, let the server work out
 * the placements, and compare its answer with what the laptop showed. The server is the final
 * word. A difference is never swallowed: it becomes a notice naming the class and the dogs, kept
 * until the secretary dismisses it, because a sheet may already be printed.
 */
import { formatPlacement } from '@/components/classes/ClassResultsTable/utils';
import {
  readLocalPlacements,
  updateLocalPlacements,
  type ClassSnapshot,
  type PendingFlip,
  type PlacementNotice,
  type StoredTie,
} from './localPlacementStore';

export interface ServerEntryPlacement {
  id: string;
  placement: number | null;
  tie: StoredTie;
}

export interface ReconcileDeps {
  showId: string;
  isOnline: () => boolean;
  /** True while this device still holds a change the server has not acknowledged. */
  hasPendingWrites: () => Promise<boolean>;
  /** Records a coin flip on the server (`set_class_tie_order`), one group per entry of `orders`. */
  sendFlips: (input: { classId: string; orders: string[][] }) => Promise<void>;
  /** Downloads the show's entries so the server's placements are on this device. */
  pullShow: (trialId: string | null) => Promise<void>;
  readServerClass: (classId: string) => Promise<ServerEntryPlacement[]>;
  /** `faults|points|time` per entry id as the server's scores now stand on this device. */
  readScores: (classId: string) => Promise<Record<string, string>>;
}

export type ReconcileOutcome = 'nothing' | 'waiting' | 'done';

function describe(placement: number | null, tie: StoredTie): string {
  if (placement === null) return 'not placed';
  const place = formatPlacement(placement);
  if (tie === 'shared') return `${place} (tie)`;
  if (tie === 'unresolved') return `${place}, tied and waiting for a coin flip`;
  return place;
}

function differences(snapshot: ClassSnapshot, server: readonly ServerEntryPlacement[]): string[] {
  const lines: string[] = [];
  const byId = new Map(server.map(row => [row.id, row]));
  for (const [id, shown] of Object.entries(snapshot.entries)) {
    const row = byId.get(id);
    const there = row ?? { id, placement: null, tie: null as StoredTie };
    if (shown.placement === there.placement && shown.tie === there.tie) continue;
    lines.push(
      `${shown.label}: ${describe(shown.placement, shown.tie)} here, ${describe(there.placement, there.tie)} on the server`
    );
  }
  // A dog the server placed that this laptop did not show.
  for (const row of server) {
    if (snapshot.entries[row.id] || row.placement === null) continue;
    lines.push(
      `A dog placed ${describe(row.placement, row.tie)} on the server was not placed here`
    );
  }
  return lines;
}

let noticeCounter = 0;

/** Only the server's own refusals (the group is no longer exactly one tie) void a flip. */
export function isFlipRefusal(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  if (e?.code === 'MK016' || e?.code === 'MK017') return true;
  return typeof e?.message === 'string' && /MK01[67]/.test(e.message);
}

function noticeFor(classId: string, className: string, lines: string[]): PlacementNotice {
  noticeCounter += 1;
  return { id: `${classId}:${Date.now()}:${noticeCounter}`, classId, className, lines };
}

export async function reconcileLocalPlacements(deps: ReconcileDeps): Promise<ReconcileOutcome> {
  const start = readLocalPlacements(deps.showId);
  const classIds = new Set([...Object.keys(start.snapshots), ...start.flips.map(f => f.classId)]);
  if (classIds.size === 0) return 'nothing';
  if (!deps.isOnline() || (await deps.hasPendingWrites())) return 'waiting';

  // 1. The flips, after the scores they were judged against reached the server. Each flip is
  // settled on its own: sent, or voided with a notice, and removed from the store in the same
  // step, so a failure later never loses the notice or sends the flip twice.
  const noticeFor1 = (flip: PendingFlip, line: string) =>
    noticeFor(flip.classId, flip.className, [line]);
  for (const flip of start.flips) {
    const settle = (notice: PlacementNotice | null) =>
      updateLocalPlacements(deps.showId, current => ({
        ...current,
        flips: current.flips.filter(f => JSON.stringify(f) !== JSON.stringify(flip)),
        notices: notice ? [...current.notices, notice] : current.notices,
      }));
    const scores = await deps.readScores(flip.classId);
    const kept = flip.orders.filter(order =>
      order.entryIds.every(id => scores[id] !== undefined && scores[id] === order.scores[id])
    );
    const dropped =
      kept.length < flip.orders.length
        ? noticeFor1(
            flip,
            'A coin flip recorded here was dropped because a score changed. Record it again if the dogs are still tied.'
          )
        : null;
    if (kept.length === 0) {
      settle(dropped);
      continue;
    }
    try {
      await deps.sendFlips({ classId: flip.classId, orders: kept.map(o => o.entryIds) });
      settle(dropped);
    } catch (error) {
      if (!isFlipRefusal(error)) return 'waiting';
      settle(
        noticeFor1(
          flip,
          'The coin flip recorded here could not be saved on the server, because the scores changed. Record it again.'
        )
      );
    }
  }

  const notices: PlacementNotice[] = [];

  // 2. The server's placements, then the comparison.
  const trialIds = new Set(start.flips.map(f => f.trialId));
  await deps.pullShow(trialIds.size === 1 ? ([...trialIds][0] ?? null) : null);
  for (const classId of classIds) {
    const snapshot = start.snapshots[classId];
    if (!snapshot) continue;
    const lines = differences(snapshot, await deps.readServerClass(classId));
    if (lines.length > 0) notices.push(noticeFor(classId, snapshot.className, lines));
  }

  // 3. Done: what was compared is cleared (anything saved while this ran stays for the next pass).
  updateLocalPlacements(deps.showId, current => {
    const snapshots = { ...current.snapshots };
    for (const classId of classIds) {
      if (JSON.stringify(snapshots[classId]) === JSON.stringify(start.snapshots[classId])) {
        delete snapshots[classId];
      }
    }
    return {
      flips: current.flips,
      snapshots,
      notices: [...current.notices, ...notices],
    };
  });
  return 'done';
}
