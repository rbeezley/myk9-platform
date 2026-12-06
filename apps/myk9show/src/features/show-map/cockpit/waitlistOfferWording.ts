import { formatOfferDeadline, formatOfferWindow } from '@/lib/format/offerDeadline';

/**
 * The confirm line before an offer goes out (owner, 2026-12-06): it names the email and the
 * payment window, in the same words as the Waitlist tab's Offer dialog. A mail-in dog gets no
 * payment link and no deadline, so the line says what is held instead.
 */
export function offerConfirmLine(input: {
  dogName: string;
  joinedVia: 'online' | 'mail_in' | null;
  windowHours: number;
  timeZone: string | null;
  /** When she pressed Offer: the window runs from here. */
  now: Date;
}): string {
  const { dogName, joinedVia, windowHours, timeZone, now } = input;
  if (joinedVia === 'mail_in') {
    return `${dogName} was entered by mail, so no payment link is sent. This tells the exhibitor, and the spot stays held until you record the payment or withdraw the offer.`;
  }
  const until = formatOfferDeadline(new Date(now.getTime() + windowHours * 3_600_000), timeZone);
  return `This emails the exhibitor and gives them ${formatOfferWindow(windowHours)} to pay${
    until ? ` (until ${until})` : ''
  }. If they don't pay in time, the offer ends and the spot opens again.`;
}
