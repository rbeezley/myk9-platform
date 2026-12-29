/**
 * The dashboard's "Open system health" names the alert it came from
 * (`/admin/health?alert=<id>`); this finds it on the board (MYK9-3743).
 * `#unresolved-alerts` asks for the list itself.
 */
import { useCallback, useState } from 'react';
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

/**
 * What a link has already jumped to, so a later poll never scrolls the admin
 * back. System health holds it, because the alerts card remounts whenever the
 * page swaps between its loading, error and loaded layouts.
 */
export type RevealLog = Pick<Set<string>, 'has' | 'add'>;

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
  isLoading,
  revealLog,
  pageSettled,
}: {
  alerts: OperatorAlert[] | undefined;
  groups: AlertGroup[];
  isFetching: boolean;
  isError: boolean;
  isLoading: boolean;
  revealLog?: RevealLog | undefined;
  /** False while the page around the list is still loading and will move it. */
  pageSettled: boolean;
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

  // Once cleared it stays said: the next poll must not take the notice away.
  const [clearedId, setClearedId] = useState<string | null>(null);

  let state: LinkedAlertState = 'none';
  if (alertId) {
    // A failed read first: the list is hidden then, even when a cached copy holds the alert.
    if (isError) state = 'unknown';
    else if (groupIndex >= 0) state = 'listed';
    else if (alerts?.some(alert => alert.id === alertId)) state = 'waiting-for-you';
    else if (clearedId === alertId) state = 'cleared';
    // A cached list can be older than the alert: wait for the read in flight.
    else if (alerts && !isFetching && seenId !== alertId) state = 'cleared';
  }
  if (state === 'cleared' && clearedId !== alertId) setClearedId(alertId);

  const [ownLog] = useState<RevealLog>(() => new Set<string>());
  const log = revealLog ?? ownLog;
  const settled = pageSettled && !isLoading;
  const link = `${alertId ?? ''}${hash}`;

  const useRevealOnce = (target: 'alert' | 'notice' | 'section') =>
    useCallback(
      (element: HTMLElement | null) => {
        const key = `${target}:${link}`;
        if (!element || log.has(key)) return;
        revealElement(element);
        // A jump made while still loading is redone once things stop moving.
        if (settled) log.add(key);
      },
      [target, link, settled, log]
    );

  return {
    alertId,
    groupIndex,
    state,
    /** The list itself was asked for, or is the only thing left to show. */
    revealSection: hash === `#${ALERTS_SECTION_ID}` || state === 'unknown',
    revealAlert: useRevealOnce('alert'),
    revealNotice: useRevealOnce('notice'),
    revealList: useRevealOnce('section'),
  };
}
