/**
 * What a club still needs, for the site admin's Clubs list (MYK9-2514).
 *
 * The approval and bank lines are the `blockers` keys from `admin_club_readiness()`, which reads
 * `private.club_publish_blockers_for`: the same rule behind the secretary's "Before you can
 * publish" list. They are mapped here, never re-derived.
 */

export interface ClubReadinessRow {
  club_id: string;
  blockers: string[];
  has_published_or_draft_show: boolean;
  /** Typed non-null in the generated types, but SQL returns NULL for a club with no request. */
  request_status: string | null;
}

export type ClubNeedKind = 'approval' | 'declined' | 'bank' | 'show';

export interface ClubNeed {
  kind: ClubNeedKind;
  label: string;
  /** Where the need is dealt with; null when the row itself is the place (no show yet). */
  href: string | null;
}

export const ONBOARDING_HREF = '/admin/onboarding';

export function clubNeeds(row: ClubReadinessRow): ClubNeed[] {
  const needs: ClubNeed[] = [];
  const blockers = row.blockers ?? [];
  if (blockers.includes('club_not_approved')) {
    needs.push(
      row.request_status === 'denied'
        ? { kind: 'declined', label: 'Declined', href: null }
        : { kind: 'approval', label: 'Waiting for approval', href: ONBOARDING_HREF }
    );
  }
  if (blockers.includes('payouts_not_enabled')) {
    needs.push({
      kind: 'bank',
      label: 'No bank account',
      href: `/clubs/${row.club_id}?tab=payments`,
    });
  }
  if (!row.has_published_or_draft_show) {
    needs.push({ kind: 'show', label: 'No show yet', href: null });
  }
  return needs;
}

export function clubNeedsByClub(rows: readonly ClubReadinessRow[]): Map<string, ClubNeed[]> {
  const map = new Map<string, ClubNeed[]>();
  for (const row of rows) {
    const needs = clubNeeds(row);
    if (needs.length > 0) map.set(row.club_id, needs);
  }
  return map;
}
