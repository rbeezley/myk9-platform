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
  /** "Armband 4, Rex": names a dog only the server placed. Absent when the dog is not known here. */
  label?: string;
  placement: number | null;
  tie: StoredTie;
}

export interface ReconcileDeps {
  showId: string;
  currentUserId: () => Promise<string | null>;
  isOnline: () => boolean;
  /**
   * The classes (of those asked about) that still hold a change the server has not acknowledged.
   * One busy class must not hold back the others (MYK9-3162).
   */
  blockedClasses: (classIds: string[]) => Promise<ReadonlySet<string>>;
  /** Downloads the show's entries so the server's placements are on this device. */
  pullShow: (trialId: string | null) => Promise<void>;
  readServerClass: (classId: string) => Promise<ServerEntryPlacement[]>;
}

/** 'partial': some classes were compared and cleared, others are still held back. */
/**
 * How the notice names a dog only the server placed. The armband alone still names it when the dog
 * record has not downloaded yet; no name and no armband leaves the generic wording.
 */
export function serverDogLabel(
  armband: unknown,
  name: string | null | undefined
): string | undefined {
  const band = armband === null || armband === undefined || armband === '' ? null : String(armband);
  if (band && name) return `Armband ${band}, ${name}`;
  if (band) return `Armband ${band}`;
  return name || undefined;
}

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
      `${row.label ?? 'A dog'}: not placed here, ${describe(row.placement, row.tie)} on myK9Show`
    );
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
  if (!deps.isOnline()) return 'waiting';
  const blocked = await deps.blockedClasses([...classIds]);
  const ready = [...classIds].filter(classId => !blocked.has(classId));
  if (ready.length === 0) return 'waiting';

  const notices: PlacementNotice[] = [];

  // 1. The server's placements, then the comparison, for the classes with nothing left to send.
  await deps.pullShow(null);
  for (const classId of ready) {
    const snapshot = start.snapshots[classId];
    if (!snapshot) continue;
    const lines = differences(snapshot, await deps.readServerClass(classId));
    if (lines.length > 0) notices.push(noticeFor(classId, snapshot.className, lines));
  }

  // 2. Done: what was compared is cleared (anything saved while this ran stays for the next pass).
  const saved = updateLocalPlacements(deps.showId, current => {
    const snapshots = { ...current.snapshots };
    for (const classId of ready) {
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
  // A class still held back is retried too.
  if (!saved) return 'waiting';
  return ready.length === classIds.size ? 'done' : 'partial';
}
