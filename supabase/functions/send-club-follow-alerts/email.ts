import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';
import { whenAndWhere } from './when.ts';

export interface FollowAlert {
  showId: string;
  showName: string;
  clubName: string;
  unsubscribeToken: string;
  closesAt: string | null;
  timeZone: string;
  /** The show's calendar dates, YYYY-MM-DD. */
  startDate: string | null;
  endDate: string | null;
  /** "City, ST", or null when the show names no town. */
  place: string | null;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "Feb 10 at 5:00 PM CST", read in the show's own zone and naming it (an out-of-state follower must not read it as local). A bad zone falls back to UTC rather than throwing. */
export function formatClose(closesAt: string, timeZone: string): string {
  const instant = new Date(new Date(closesAt).getTime() - 60_000);
  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  };
  let parts: string;
  try {
    parts = new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(instant);
  } catch {
    parts = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(instant);
  }
  return parts.replace(',', ' at');
}

export function buildFollowAlertSubject(alert: FollowAlert): string {
  return `Entries are open: ${alert.showName}`;
}

export function showUrl(appOrigin: string, showId: string): string {
  return `${appOrigin}/shows/${encodeURIComponent(showId)}`;
}

export function unfollowUrl(appOrigin: string, token: string): string {
  return `${appOrigin}/unfollow?t=${encodeURIComponent(token)}`;
}

export function buildFollowAlertHtml(alert: FollowAlert, appOrigin: string): string {
  const show = escapeHtml(alert.showName);
  const club = escapeHtml(alert.clubName);
  const facts = whenAndWhere(alert.startDate, alert.endDate, alert.place);
  const when = facts ? `<p style="margin: 0 0 8px;"><strong>${escapeHtml(facts)}</strong></p>` : '';
  const closes = alert.closesAt
    ? `<p style="margin: 0 0 8px;">Entries close ${escapeHtml(formatClose(alert.closesAt, alert.timeZone))}.</p>`
    : '';
  const stop = escapeHtml(unfollowUrl(appOrigin, alert.unsubscribeToken));
  const settings = escapeHtml(`${appOrigin}/account`);
  return brandedEmail({
    title: `Entries are open: ${show}`,
    preview: `${club} just opened entries.`,
    body: `<p style="margin: 0 0 8px;">${club} just opened entries for ${show}.</p>${when}${closes}${brandedEmailButton(
      escapeHtml(showUrl(appOrigin, alert.showId)),
      'Enter your dogs'
    )}`,
    footerNote: `You follow ${club}. <a href="${stop}">Stop these alerts</a> or manage them in your <a href="${settings}">notification settings</a>.`,
  });
}
