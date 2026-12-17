/**
 * MYK9-3130: after reconnecting, download the server's placements and compare its answer with
 * what the laptop showed. The server is the final word. A difference is never swallowed: it becomes a notice naming the class and the dogs, kept
 * until the secretary dismisses it, because a sheet may already be printed.
 */
import { formatPlacement } from '@/components/classes/ClassResultsTable/utils';
import {
  ownsLocalPlacements,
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
  currentUserId: () => Promise<string | null>;
  isOnline: () => boolean;
  /** True while this device still holds a change the server has not acknowledged. */
  hasPendingWrites: (classIds: string[]) => Promise<boolean>;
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
  const byId = new Map(server.map(row => [row.id, row]));
  for (const [id, shown] of Object.entries(snapshot.entries)) {
    const row = byId.get(id);
    const there = row ?? { id, placement: null, tie: null as StoredTie };
    if (shown.placement === there.placement && shown.tie === there.tie) continue;
    lines.push(
      `${shown.label}: ${describe(shown.placement, shown.tie)} here, ${describe(there.placement, there.tie)} on myK9Show`
    );
  }
  // A dog the server placed that this laptop did not show.
  for (const row of server) {
    if (snapshot.entries[row.id] || row.placement === null) continue;
    lines.push(`A dog placed ${describe(row.placement, row.tie)} on myK9Show was not placed here`);
  }
  return lines;
}

let noticeCounter = 0;

function noticeFor(classId: string, className: string, lines: string[]): PlacementNotice {
  noticeCounter += 1;
  return { id: `${classId}:${Date.now()}:${noticeCounter}`, classId, className, lines };
}

export async function reconcileLocalPlacements(deps: ReconcileDeps): Promise<ReconcileOutcome> {
  const start = readLocalPlacements(deps.showId);
  const classIds = new Set(Object.keys(start.snapshots));
  if (classIds.size === 0) return 'nothing';
  if (!ownsLocalPlacements(start, await deps.currentUserId())) return 'nothing';
  if (!deps.isOnline() || (await deps.hasPendingWrites([...classIds]))) return 'waiting';

  const notices: PlacementNotice[] = [];

  // 1. The server's placements, then the comparison.
  await deps.pullShow(null);
  for (const classId of classIds) {
    const snapshot = start.snapshots[classId];
    if (!snapshot) continue;
    const lines = differences(snapshot, await deps.readServerClass(classId));
    if (lines.length > 0) notices.push(noticeFor(classId, snapshot.className, lines));
  }

  // 2. Done: what was compared is cleared (anything saved while this ran stays for the next pass).
  const saved = updateLocalPlacements(deps.showId, current => {
    const snapshots = { ...current.snapshots };
    for (const classId of classIds) {
      if (JSON.stringify(snapshots[classId]) === JSON.stringify(start.snapshots[classId])) {
        delete snapshots[classId];
      }
    }
    return {
      ...current,
      snapshots,
      notices: [...current.notices, ...notices],
    };
  });
  // Cleanup that could not be kept is retried: the notices are rebuilt on the next pass.
  return saved ? 'done' : 'waiting';
}
