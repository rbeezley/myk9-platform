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
  for (const row of server) {
    const shown = snapshot.entries[row.id];
    if (!shown) continue;
    if (shown.placement === row.placement && shown.tie === row.tie) continue;
    lines.push(
      `${shown.label}: ${describe(shown.placement, shown.tie)} here, ${describe(row.placement, row.tie)} on the server`
    );
  }
  return lines;
}

function noticeFor(classId: string, className: string, lines: string[]): PlacementNotice {
  return { id: `${classId}:${Date.now()}`, classId, className, lines };
}

export async function reconcileLocalPlacements(deps: ReconcileDeps): Promise<ReconcileOutcome> {
  const start = readLocalPlacements(deps.showId);
  const classIds = new Set([...Object.keys(start.snapshots), ...start.flips.map(f => f.classId)]);
  if (classIds.size === 0) return 'nothing';
  if (!deps.isOnline() || (await deps.hasPendingWrites())) return 'waiting';

  // 1. The flips, after the scores they were judged against reached the server.
  const notices: PlacementNotice[] = [];
  for (const flip of start.flips) {
    try {
      await deps.sendFlips({ classId: flip.classId, orders: flip.orders.map(o => o.entryIds) });
    } catch {
      // The server refuses a flip for dogs that are no longer exactly one tie group (MK016).
      notices.push(
        noticeFor(flip.classId, flip.className, [
          'The coin flip recorded here could not be saved on the server, because the scores changed. Record it again.',
        ])
      );
    }
  }

  // Sent (or refused): never sent twice, even if the download below fails and this runs again.
  updateLocalPlacements(deps.showId, current => ({
    ...current,
    flips: current.flips.filter(
      f => !start.flips.some(s => JSON.stringify(s) === JSON.stringify(f))
    ),
  }));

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
