/**
 * The dashboard's "Open system health" names the alert it came from
 * (`/admin/health?alert=<id>`); this finds it on the board (MYK9-3743).
 * `#unresolved-alerts` asks for the list itself.
 */
import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { AlertGroup } from './operatorAlertsSelectors';
import type { OperatorAlert } from './operatorAlertsTypes';

export const ALERTS_SECTION_ID = 'unresolved-alerts';

export function healthAlertHref(alertId: string): string {
  return `/admin/health?alert=${encodeURIComponent(alertId)}`;
}

/** Scroll to and focus an element. A module-level function, so as a ref it runs
 * once per mount rather than on every render. */
export function revealElement(element: HTMLElement | null): void {
  if (!element) return;
  element.scrollIntoView?.({ block: 'start' });
  element.focus({ preventScroll: true });
}

export type LinkedAlertState =
  /** No link, or the answer is not in yet. */
  | 'none'
  /** It is on the list. */
  | 'listed'
  /** Left off the list because Waiting for you stands for it. */
  | 'waiting-for-you'
  /** The list was read and no longer holds it. */
  | 'cleared'
  /** The list could not be read. */
  | 'unknown';

export function useLinkedAlert({
  alerts,
  groups,
  isFetching,
  isError,
}: {
  alerts: OperatorAlert[] | undefined;
  groups: AlertGroup[];
  isFetching: boolean;
  isError: boolean;
}) {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const alertId = searchParams.get('alert');
  const groupIndex = alertId
    ? groups.findIndex(group => group.alerts.some(alert => alert.id === alertId))
    : -1;

  // An alert the admin resolves while looking at it has not "already cleared".
  const [seenId, setSeenId] = useState<string | null>(null);
  if (alertId && groupIndex >= 0 && seenId !== alertId) setSeenId(alertId);

  let state: LinkedAlertState = 'none';
  if (alertId) {
    if (groupIndex >= 0) state = 'listed';
    else if (alerts?.some(alert => alert.id === alertId)) state = 'waiting-for-you';
    else if (isError) state = 'unknown';
    // A cached list can be older than the alert: wait for the read in flight.
    else if (alerts && !isFetching && seenId !== alertId) state = 'cleared';
  }

  return {
    alertId,
    groupIndex,
    state,
    /** The list itself was asked for, or is the only thing left to show. */
    revealSection: hash === `#${ALERTS_SECTION_ID}` || state === 'unknown',
  };
}
