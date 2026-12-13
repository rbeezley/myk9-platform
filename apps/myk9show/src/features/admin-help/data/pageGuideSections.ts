import type { GuideSection } from '@/lib/help';

/**
 * Which help guide section explains each page (MYK9-2396).
 *
 * Keyed by the same path patterns as `pageDirectory`; `pageGuideSections.test.ts` fails when a
 * catalogued page has neither a section nor an explicit `null`, and when a section's anchor is not
 * a heading in its guide. `null` means "no guide section answers this page": the page then shows no
 * help link rather than a dead one. Admin pages are null because the guides are written for the four
 * member roles.
 */
const secretary = (anchor: string): GuideSection => ({ guide: 'secretary-guide', anchor });
const exhibitor = (anchor: string): GuideSection => ({ guide: 'exhibitor-guide', anchor });
const clubAdmin = (anchor: string): GuideSection => ({ guide: 'club-admin-guide', anchor });
const judge = (anchor: string): GuideSection => ({ guide: 'judge-steward-guide', anchor });

const FIND_A_SHOW = exhibitor('section-1--find-a-show');
const TRACK_ENTRY = exhibitor('section-5--track-your-entry');
const ENTER_A_SHOW = exhibitor('section-4--enter-a-show');
const PAYMENTS = exhibitor('section-10--payments-and-receipts');
const CLUB_PAYOUTS = clubAdmin('section-4--connect-your-bank-account-to-receive-payouts');

export const PAGE_GUIDE_SECTIONS: Readonly<Record<string, GuideSection | null>> = {
  '/admin/dashboard': null,
  '/admin/health': null,
  '/admin/help': null,
  '/admin/permissions': null,
  '/admin/permissions/roles': null,
  '/admin/permissions/roles/new': null,
  '/admin/permissions/roles/:roleId': null,
  '/admin/permissions/roles/:roleId/clone': null,
  '/admin/permissions/audit': null,
  '/admin/permissions/users': null,
  '/admin/templates': null,
  '/admin/deleted-items': null,
  '/admin/load-testing': null,
  '/admin/users': null,
  '/admin/role-requests': null,
  '/admin/payouts': null,
  '/admin/support': null,

  '/secretary/dashboard': secretary('before-you-start'),
  '/results/dashboard': null,
  '/secretary/create-show/wizard': secretary('1--create-a-show-its-trials-and-its-classes'),
  '/shows/:showId/entries': secretary('4--approve-or-accept-online-entries'),
  '/shows/:showId/reports': secretary('25--registry-reports'),
  '/shows/:showId/results': secretary('26--close-out-the-show'),
  '/people': null,

  '/shows': FIND_A_SHOW,
  '/shows/:id': FIND_A_SHOW,
  '/shows/:showId/trials/:trialId': FIND_A_SHOW,
  '/trials/:trialId': FIND_A_SHOW,
  '/shows/:showId/trials/:trialId/classes/:classId': exhibitor(
    'section-6--see-your-place-in-the-run-order'
  ),
  '/classes/:classId': exhibitor('section-6--see-your-place-in-the-run-order'),
  '/shows/:showId/trials/:trialId/classes/:classId/results': exhibitor(
    'section-8--view-your-results'
  ),
  '/browse-shows': FIND_A_SHOW,
  '/registration': FIND_A_SHOW,

  '/my-entries': TRACK_ENTRY,
  '/exhibitor/entries': TRACK_ENTRY,
  '/exhibitor/analytics': null,
  '/exhibitor/payments': PAYMENTS,
  '/dogs': exhibitor('section-3--add-your-dog'),
  '/dogs/:id': exhibitor('section-11--manage-your-dogs-profile'),
  '/clubs': exhibitor('section-12--add-a-club-join-one-or-ask-for-secretary-access'),
  '/clubs/:id': exhibitor('section-12--add-a-club-join-one-or-ask-for-secretary-access'),
  '/subscription': null,
  '/shows/:showId/register': ENTER_A_SHOW,
  '/cart': ENTER_A_SHOW,
  '/checkout/success': PAYMENTS,
  '/checkout/cancel': PAYMENTS,
  '/tv/:showId': null,
  '/support': exhibitor('still-need-help'),

  '/club-admin/members': clubAdmin('section-7--club-members'),
  '/club-admin/members/:clubId': clubAdmin('section-7--club-members'),
  '/club-admin/payments': clubAdmin('section-5--payout-timing-and-history'),
  '/club-admin/payments/:clubId': CLUB_PAYOUTS,

  '/judge/dashboard': judge('find-your-class'),
};

/**
 * Pages every role can open but that mean different things to the people running the show: the
 * guide section a secretary, club admin or site admin needs is not the exhibitor's. Same
 * contract as above; `null` shows no link to a manager.
 */
export const MANAGER_PAGE_GUIDE_SECTIONS: Readonly<Record<string, GuideSection | null>> = {
  '/shows/:id': secretary('check-the-show-is-ready'),
  '/shows/:showId/trials/:trialId': secretary('check-the-show-is-ready'),
  '/trials/:trialId': secretary('check-the-show-is-ready'),
  '/shows/:showId/trials/:trialId/classes/:classId': secretary(
    '17--run-a-class-status-start-time-delays'
  ),
  '/classes/:classId': secretary('17--run-a-class-status-start-time-delays'),
  '/shows/:showId/trials/:trialId/classes/:classId/results': secretary(
    '22--print-the-results-sheet'
  ),
};
