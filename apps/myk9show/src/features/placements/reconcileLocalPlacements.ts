/**
 * MYK9-3130: after reconnecting, send the coin flips this laptop recorded, let the server work out
 * the placements, and compare its answer with what the laptop showed. The server is the final
 * word. A difference is never swallowed: it becomes a notice naming the class and the dogs, kept
 * until the secretary dismisses it, because a sheet may already be printed.
 */
import { formatPlacement } from '@/components/classes/ClassResultsTable/utils';
import {
  isFlipOrderQueued,
  purgeRetiredOrders,
  ownsLocalPlacements,
  readLocalPlacements,
  settleFlipOrder,
  updateLocalPlacements,
  type ClassSnapshot,
  type LocalPlacementState,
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
  /** Records a coin flip on myK9Show (`set_class_tie_order`), one group per entry of `orders`. */
  sendFlips: (input: { classId: string; orders: string[][] }) => Promise<void>;
  /** Downloads the show's entries so the server's placements are on this device. */
  pullShow: (trialId: string | null) => Promise<void>;
  readServerClass: (classId: string) => Promise<ServerEntryPlacement[]>;
  /** `faults|points|time` per entry id as the server's scores now stand on this device. */
  readScores: (classId: string) => Promise<Record<string, string>>;
}

export type ReconcileOutcome = 'nothing' | 'waiting' | 'done';

/** The dogs of one tie in the order myK9Show places them, or null while any is not placed. */
function serverOrder(rows: readonly (ServerEntryPlacement | undefined)[]): string[] | null {
  if (rows.some(row => !row || row.placement === null)) return null;
  return [...(rows as ServerEntryPlacement[])]
    .sort((a, b) => (a.placement ?? 0) - (b.placement ?? 0))
    .map(row => row.id);
}

function sameOrder(a: readonly string[] | null, b: readonly string[]): boolean {
  return a !== null && a.length === b.length && a.every((id, i) => id === b[i]);
}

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

const DROPPED_LINE =
  'A coin flip recorded here was dropped because a score changed. Record it again if the dogs are still tied.';
const ALREADY_FLIPPED_LINE =
  'A coin flip recorded here was not sent because myK9Show already has a different result for these dogs.';
const REFUSED_LINE =
  'The coin flip recorded here could not be saved on myK9Show, because the scores changed. Record it again.';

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

async function pullFor(deps: ReconcileDeps, state: LocalPlacementState): Promise<void> {
  const trialIds = new Set(state.flips.map(f => f.trialId));
  await deps.pullShow(trialIds.size === 1 ? ([...trialIds][0] ?? null) : null);
}

export async function reconcileLocalPlacements(deps: ReconcileDeps): Promise<ReconcileOutcome> {
  const start = readLocalPlacements(deps.showId);
  const classIds = new Set([...Object.keys(start.snapshots), ...start.flips.map(f => f.classId)]);
  // Cleanup of orders an online flip replaced comes first: they must be gone from storage too.
  if (!purgeRetiredOrders(deps.showId)) return 'waiting';
  if (classIds.size === 0) return 'nothing';
  if (!ownsLocalPlacements(start, await deps.currentUserId())) return 'nothing';
  if (!deps.isOnline() || (await deps.hasPendingWrites([...classIds]))) return 'waiting';

  // The scores on this device are the server's only after a fresh download: another device may
  // have corrected a tied dog while this laptop was away.
  if (start.flips.length > 0) await pullFor(deps, start);

  // 1. The flips, after the scores they were judged against reached the server. Each tie order
  // is settled on its own (sent, dropped or refused) and leaves the store in the same step as
  // its notice, so a later failure never loses a notice, sends it twice or voids another order.
  for (const flip of start.flips) {
    const scores = await deps.readScores(flip.classId);
    const serverRows = new Map((await deps.readServerClass(flip.classId)).map(r => [r.id, r]));
    for (const order of flip.orders) {
      // An online save may have replaced it since this pass started.
      if (!isFlipOrderQueued(deps.showId, flip.classId, order)) continue;
      const settle = (line: string | null): boolean =>
        settleFlipOrder(
          deps.showId,
          flip.classId,
          order,
          line ? noticeFor(flip.classId, flip.className, [line]) : null
        );
      const unchanged = order.entryIds.every(
        id => scores[id] !== undefined && scores[id] === order.scores[id]
      );
      if (!unchanged) {
        if (!settle(DROPPED_LINE)) return 'waiting';
        continue;
      }
      // What myK9Show holds for these dogs now decides whether this order may be sent.
      const rows = order.entryIds.map(id => serverRows.get(id));
      const waiting = rows.every(row => row?.tie === 'unresolved');
      if (!waiting) {
        const held = serverOrder(rows);
        if (sameOrder(held, order.entryIds)) {
          // myK9Show already holds exactly this order: nothing to send, nothing to report.
          if (!settle(null)) return 'waiting';
          continue;
        }
        if (!(order.baseline && sameOrder(held, order.baseline))) {
          // Someone else decided these dogs differently since this was recorded.
          if (!settle(ALREADY_FLIPPED_LINE)) return 'waiting';
          continue;
        }
      }
      try {
        await deps.sendFlips({ classId: flip.classId, orders: [order.entryIds] });
        // Sent: if this cannot be recorded the order would be sent again, which the server
        // treats as the same flip, so retry the bookkeeping on the next pass.
        if (!settle(null)) return 'waiting';
      } catch (error) {
        if (!isFlipRefusal(error)) return 'waiting';
        if (!settle(REFUSED_LINE)) return 'waiting';
      }
    }
  }

  const notices: PlacementNotice[] = [];

  // 2. The server's placements, then the comparison.
  await pullFor(deps, start);
  for (const classId of classIds) {
    const snapshot = start.snapshots[classId];
    if (!snapshot) continue;
    const lines = differences(snapshot, await deps.readServerClass(classId));
    if (lines.length > 0) notices.push(noticeFor(classId, snapshot.className, lines));
  }

  // 3. Done: what was compared is cleared (anything saved while this ran stays for the next pass).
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
