// MYK9-2402 PR2a: a reply on a show-day priority ticket says so on the lock screen.

export const SHOW_DAY_TITLE_PREFIX = 'Show day: ';

/** Push title for a support reply; "Show day: " leads when the ticket is show-day priority. */
export function supportPushTitle(senderName: string, isShowDayPriority: boolean): string {
  const title = `Support reply from ${senderName}`;
  return isShowDayPriority ? `${SHOW_DAY_TITLE_PREFIX}${title}` : title;
}
