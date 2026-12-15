import { getJudgeLimitsHref } from '@/components/entries/management/entryManagementViews';
import { getShowEditHref } from '@/components/shows/showEditRoutes';
import type { ShowDeskToolSection } from '@/features/show-map/ShowDeskToolsSheet';

/**
 * The Show Desk tools that are only a door to a page that already owns the work: no panel body
 * (`content: null`), the row goes straight to `href`. One concern, one page.
 */
export function buildShowDeskDoorTools(
  showId: string,
  secretaryOnlyReason: string | undefined
): Record<
  'messageExhibitors' | 'sentMessages' | 'emailDelivery' | 'entryFees' | 'entryLimits',
  ShowDeskToolSection
> {
  const messages = `/secretary/messages?showId=${encodeURIComponent(showId)}`;
  const secretaryOnly =
    secretaryOnlyReason !== undefined ? { disabledReason: secretaryOnlyReason } : {};
  return {
    // Opens the Message Center composer on this show, to everyone (MYK9-3054).
    messageExhibitors: {
      id: 'message-exhibitors',
      group: 'show-day',
      title: 'Message exhibitors',
      summary: "Send a message or email to this show's exhibitors",
      href: `${messages}&compose=1`,
      content: null,
    },
    // Communication History owns the list; it has no compose control.
    sentMessages: {
      id: 'sent-messages',
      group: 'show-day',
      title: 'Sent messages',
      summary: "Read this show's messages and replies",
      href: messages,
      content: null,
    },
    // MYK9-2482: Messages owns the list, and opens it for `view=email`.
    emailDelivery: {
      id: 'email-delivery',
      group: 'show-day',
      title: 'Email delivery',
      summary: "See which of this show's emails arrived and which need attention",
      href: `${messages}&view=email`,
      content: null,
    },
    // The Fees tab of Edit show owns the show fee and says how many classes charge their own.
    entryFees: {
      id: 'entry-fees',
      group: 'show-logistics',
      title: 'Entry fees',
      summary: 'Show fees, and which classes charge their own',
      href: getShowEditHref(showId, 'fees'),
      ...secretaryOnly,
      content: null,
    },
    // Judge limits live on the Waitlist tab of Entry Forms.
    entryLimits: {
      id: 'entry-limits',
      group: 'show-logistics',
      title: 'Entry limits',
      summary: 'Daily limit per judge, and the waitlist that follows',
      href: getJudgeLimitsHref(showId),
      ...secretaryOnly,
      content: null,
    },
  };
}
