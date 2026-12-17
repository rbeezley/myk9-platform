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
  /** "Armband 12, Rex": names a dog this laptop did not show. */
  label?: string;
}

export interface ReconcileDeps {
  showId: string;
  currentUserId: () => Promise<string | null>;
  isOnline: () => boolean;
  /** The classes among these that still hold a change the server has not acknowledged. */
  pendingClasses: (classIds: string[]) => Promise<string[]>;
  /** Downloads the show's entries so the server's placements are on this device. */
  pullShow: (trialId: string | null) => Promise<void>;
  readServerClass: (classId: string) => Promise<ServerEntryPlacement[]>;
}

/** `partial`: some classes were compared, others still wait on an unsent score. */
export type ReconcileOutcome = 'nothing' | 'waiting' | 'partial' | 'done';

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
    lines.push(
      `${row.label ?? 'A dog'}: ${describe(row.placement, row.tie)} on myK9Show, not placed here`
    );
  }
  return lines;
}

let noticeCounter = 0;

function noticeFor(
  classId: string,
  className: string,
  lines: string[],
  userId: string | null
): PlacementNotice {
  noticeCounter += 1;
  return { id: `${classId}:${Date.now()}:${noticeCounter}`, classId, className, lines, userId };
}

export async function reconcileLocalPlacements(deps: ReconcileDeps): Promise<ReconcileOutcome> {
  const start = readLocalPlacements(deps.showId);
  const all = Object.keys(start.snapshots);
  if (all.length === 0) return 'nothing';
  const userId = await deps.currentUserId();
  if (!ownsLocalPlacements(start, userId)) return 'nothing';
  if (!deps.isOnline()) return 'waiting';
  // Each class stands alone: one whose score is still on its way (or was refused) waits, and the
  // classes already settled are compared now.
  const pending = new Set(await deps.pendingClasses(all));
  const classIds = new Set(all.filter(id => !pending.has(id)));
  if (classIds.size === 0) return 'waiting';

  const notices: PlacementNotice[] = [];

  // 1. The server's placements, then the comparison.
  await deps.pullShow(null);
  for (const classId of classIds) {
    const snapshot = start.snapshots[classId];
    if (!snapshot) continue;
    const lines = differences(snapshot, await deps.readServerClass(classId));
    if (lines.length > 0) notices.push(noticeFor(classId, snapshot.className, lines, userId));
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
  if (!saved) return 'waiting';
  return pending.size > 0 ? 'partial' : 'done';
}
