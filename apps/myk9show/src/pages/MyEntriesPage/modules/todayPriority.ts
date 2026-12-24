/**
 * The words on My Shows' Today top card (MYK9-3433, Version D). A live call is the strongest
 * thing on the page ("Juni: go to Ring 1 now"); with no call, the card is the next scheduled
 * class. Only posted facts are used: a ring that is not posted is never named, and a dog's own
 * run time is never inferred from its class's start time.
 *
 * @module MyEntriesPage/modules/todayPriority
 */

import { formatRingLabel } from '@/utils/ringLabel';
import type { ClassRowKind } from './myShowDogState';
import type { TodayRun } from './myShowsToday';

export type LiveCallKind = Extract<ClassRowKind, 'come-to-gate' | 'at-gate' | 'in-ring'>;

/** The short line above a live call's headline. */
export const CALL_KICKER: Record<LiveCallKind, string> = {
  'come-to-gate': 'Called to the gate',
  'at-gate': 'At the gate',
  'in-ring': 'In the ring',
};

/** "Juni: go to Ring 1 now", or "Juni: go to the gate now" while no ring is posted. */
export function callHeadline(run: TodayRun, kind: LiveCallKind): string {
  const ring = formatRingLabel(run.ring ?? null);
  switch (kind) {
    case 'come-to-gate':
      return `${run.dogName}: go to ${ring ?? 'the gate'} now`;
    case 'at-gate':
      return ring ? `${run.dogName}: at the ${ring} gate` : `${run.dogName}: at the gate`;
    case 'in-ring':
      return `${run.dogName}: in ${ring ?? 'the ring'} now`;
  }
}

/** What a saved call said, for a card that cannot vouch it is current. */
function staleClause(run: TodayRun, kind: LiveCallKind): string {
  switch (kind) {
    case 'come-to-gate':
      return `${run.dogName} was called to the gate`;
    case 'at-gate':
      return `${run.dogName} was at the gate`;
    case 'in-ring':
      return `${run.dogName} was in the ring`;
  }
}

/** "10:28 AM" in the device's own clock, for "Last update" lines. */
export function formatSyncTime(at: Date): string {
  return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/**
 * "Last update 10:28 AM: Juni was called to the gate", or "Last saved: ..." when the app has no
 * confirmed read to name (a cold offline start).
 */
export function staleCallLine(
  run: TodayRun,
  kind: LiveCallKind,
  lastUpdatedAt: Date | null
): string {
  const prefix = lastUpdatedAt ? `Last update ${formatSyncTime(lastUpdatedAt)}` : 'Last saved';
  return `${prefix}: ${staleClause(run, kind)}`;
}

export const STALE_CALL_ADVICE =
  'This may be out of date. Ask the gate steward, or check again when you have signal.';

/** The same warning while online: the read is old, and one tap checks again. */
export const AGED_CALL_ADVICE = 'This may be out of date. Check again, or ask the gate steward.';

/**
 * How long a server answer vouches for a live call. My Shows has no push for a steward's next
 * call, so past this age a call is shown as last updated, with Check again, never as current.
 */
export const CALL_FRESH_MS = 2 * 60 * 1000;

/**
 * The one rule for presenting a live call as current: online, the rows on screen are the
 * server's, and that answer is recent. Anything else is the saved-call presentation.
 */
export function isCallCurrent(input: {
  isOnline: boolean;
  isConfirmed: boolean;
  lastConfirmedAt: Date | null;
  now: number;
}): boolean {
  const { isOnline, isConfirmed, lastConfirmedAt, now } = input;
  return (
    isOnline &&
    isConfirmed &&
    lastConfirmedAt !== null &&
    now - lastConfirmedAt.getTime() <= CALL_FRESH_MS
  );
}

/** "Armband 302 · Running order 4", each part only once posted. */
export function callFacts(armband: string | null, runOrder: number | undefined): string {
  const parts: string[] = [];
  if (armband) parts.push(`Armband ${armband}`);
  if (runOrder) parts.push(`Running order ${runOrder}`);
  return parts.join(' · ');
}

/** The Today panel's connection line: names the time of the last confirmed read when there is one. */
export function offlineLine(lastUpdatedAt: Date | null): string {
  return lastUpdatedAt
    ? `Offline. Last updated ${formatSyncTime(lastUpdatedAt)}.`
    : 'Offline. Showing what this device last saved.';
}
