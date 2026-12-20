// MYK9-3285: what the show still needs before or after publishing, as rows on the Needs
// Attention tab. Two kinds, never mixed: the server's publish blockers (required: publishing is
// refused until they are fixed) and the registry's premium requirements (they warn and never stop
// publishing). Pure, so Show Desk and Needs Attention count them the same way.

import { getShowEntryDatesHref, getShowOwnPremiumHref } from '@/components/shows/showEditRoutes';
import { clubPaymentsHref } from '@/features/payments/useCanOpenClubPayments';
import type { PremiumFactId } from '@/features/premium/premiumFacts';

import type { PublishBlocker } from './publishBlockers';
import type { PublishBlockersState } from './usePublishBlockers';

/** The id of the "what publishing needs" part of the Needs Attention page. */
export const PUBLISH_REQUIREMENTS_ANCHOR = 'publish-requirements';

/** `/shows/:id/attention#publish-requirements`: where "See what blocks publishing" lands. */
export function getPublishRequirementsHref(showId: string): string {
  return `/shows/${encodeURIComponent(showId)}/attention#${PUBLISH_REQUIREMENTS_ANCHOR}`;
}

export interface PublishAttentionCountInput {
  /** Only a draft has anything to publish, so only a draft asks the server for blockers. */
  isDraft: boolean;
  required: PublishBlockersState;
  registryItemCount: number;
  /**
   * The registry check is still reading, a source behind a required fact failed, or the schedule
   * it reads is unconfirmed: its list is not "nothing missing".
   */
  registryUnread: boolean;
}

/**
 * One count per row, both kinds (owner, 2026-12-20). A check that has not answered is never a
 * calm zero: it makes the count a floor, the same "+" the tab already uses.
 */
export function countPublishAttention(input: PublishAttentionCountInput): {
  count: number;
  unread: boolean;
} {
  const requiredRead = !input.isDraft || input.required.state === 'ready';
  const required = input.isDraft ? input.required.blockers.length : 0;
  return {
    count: required + input.registryItemCount,
    unread: !requiredRead || input.registryUnread,
  };
}

/**
 * Where a saved show's blocker is fixed, or undefined when it is someone else's step (myK9Show's
 * club approval, or payouts the viewer cannot open). The wizard adds its own draft rules on top.
 */
export function savedShowBlockerHref(
  blocker: PublishBlocker,
  showId: string,
  clubId: string | undefined,
  canOpenPayments: boolean
): string | undefined {
  switch (blocker.key) {
    case 'payouts_not_enabled':
      return clubId && canOpenPayments ? clubPaymentsHref(clubId) : undefined;
    case 'premium_not_published':
      return getShowOwnPremiumHref(showId);
    case 'entry_dates_missing':
    case 'entry_dates_out_of_order':
    case 'draw_window_too_short':
      return getShowEntryDatesHref(showId);
    default:
      return undefined;
  }
}

const BLOCKER_ACTION: Partial<Record<string, string>> = {
  payouts_not_enabled: 'Open payouts',
  premium_not_published: 'Edit premium list',
  entry_dates_missing: 'Set entry dates',
  entry_dates_out_of_order: 'Fix entry dates',
  draw_window_too_short: 'Change entry dates',
};

/** The words on a blocker's button: what it does, not a generic "Fix it" (Codex, mockup v2). */
export function publishBlockerActionLabel(blocker: PublishBlocker): string {
  return BLOCKER_ACTION[blocker.key] ?? 'Fix it';
}

const REQUIREMENT_ACTION: Partial<Record<PremiumFactId, string>> = {
  clubName: 'Edit club',
  venue: 'Add venue',
  dates: 'Set show dates',
  eventNumber: 'Add event number',
  fees: 'Set fees',
  classes: 'Select classes',
  judges: 'Assign judge',
  judgeAffiliation: 'Add affiliation',
  secretary: 'Add secretary',
  chair: 'Add trial chair',
  secretaryAddress: 'Add address',
  chairAddress: 'Add address',
  // The contact lives on the official's own profile; Personnel is where they are chosen.
  secretaryContact: 'Review personnel',
  chairContact: 'Review personnel',
  vetClinic: 'Add vet clinic',
  accommodations: 'Add hotels',
  awards: 'Add awards',
  entryWindow: 'Set entry dates',
  officers: 'Add officers',
  committee: 'Add committee',
};

/** The words on a registry requirement's button; "Fix it" when no short name fits. */
export function requirementActionLabel(id: PremiumFactId): string {
  return REQUIREMENT_ACTION[id] ?? 'Fix it';
}

/**
 * A requirement sentence as a bold line and a grey hint: "AKC requires a judge for link-one." and
 * "Assign one to its classes in Select classes." The words are the existing ones, unchanged.
 */
export function splitRequirementMessage(message: string): { line: string; hint: string | null } {
  const stop = message.indexOf('. ');
  if (stop === -1) return { line: message, hint: null };
  return { line: message.slice(0, stop + 1), hint: message.slice(stop + 2).trim() || null };
}

/**
 * Registry facts a server blocker already states as required. When the server lists the blocker,
 * the registry's warn-only row for the same gap is dropped, so one gap never reads as both
 * "required" and "won't prevent you from publishing" (Codex round 3).
 */
const REGISTRY_FACTS_COVERED_BY_BLOCKER: Readonly<Record<string, readonly PremiumFactId[]>> = {
  entry_dates_missing: ['entryWindow'],
};

export function withoutBlockerDuplicates<T extends { id: PremiumFactId }>(
  registryItems: readonly T[],
  required: PublishBlockersState
): readonly T[] {
  if (required.state !== 'ready' || required.blockers.length === 0) return registryItems;
  const covered = new Set<PremiumFactId>(
    required.blockers.flatMap(b => REGISTRY_FACTS_COVERED_BY_BLOCKER[b.key] ?? [])
  );
  if (covered.size === 0) return registryItems;
  return registryItems.filter(item => !covered.has(item.id));
}
