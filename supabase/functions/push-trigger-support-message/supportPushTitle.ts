// MYK9-2402 PR2a: a message on a show-day priority ticket says so on the lock screen of the
// site admins it pages. The owner's phone gets the operator's reply title unchanged.

export const SHOW_DAY_TITLE_PREFIX = 'Show day: ';

/** Push title for a support message; "Show day: " leads only on pushes to site admins. */
export function supportPushTitle(
  senderName: string,
  isShowDayPriority: boolean,
  isFromOperator: boolean
): string {
  const title = `Support reply from ${senderName}`;
  return isShowDayPriority && !isFromOperator ? `${SHOW_DAY_TITLE_PREFIX}${title}` : title;
}
