/**
 * The "What's new" list (MYK9-3141). One list for everyone, grouped by role (owner, 2026-12-22).
 *
 * Add an entry in the same PR that makes a change people will notice: the list ships with the
 * app, so an entry appears only once its change is deployed, and it reads offline. Write for the
 * person using the app: plain words, no issue numbers, one or two sentences.
 *
 * `id` is permanent: it records what this device has already seen.
 */
export type WhatsNewAudience = 'secretary' | 'exhibitor' | 'judge';

export interface WhatsNewEntry {
  id: string;
  /** The day the change was accepted, `YYYY-MM-DD`. */
  date: string;
  audience: WhatsNewAudience;
  title: string;
  body: string;
  link?: { label: string; to: string } | { label: string; guideHref: string };
}

const OPEN_SHOWS = { label: 'Open your shows', to: '/secretary/dashboard' };
const OPEN_MY_SHOWS = { label: 'Open My Shows', to: '/exhibitor/entries' };

export const WHATS_NEW_ENTRIES: readonly WhatsNewEntry[] = [
  {
    id: 'club-settled-refunds',
    date: '2027-01-01',
    audience: 'secretary',
    title: 'Record a refund your club paid itself',
    body: 'After a show is paid out, Refund payment records what the club paid an exhibitor back directly. It shows as Refunded by the club on the entry and the Financial Report.',
    link: OPEN_SHOWS,
  },
  {
    id: 'secretary-code-sheet',
    date: '2026-12-27',
    audience: 'secretary',
    title: 'Print every access code on one page',
    body: 'In Show tools, open Access codes and choose Print code sheet for the judge and staff codes together.',
  },
  {
    id: 'secretary-welcome-tour',
    date: '2026-12-25',
    audience: 'secretary',
    title: 'A quick tour of your show',
    body: 'Show Desk offers a short, optional tour. You can take it again any time from Help, with Show me around.',
    link: OPEN_SHOWS,
  },
  {
    id: 'show-entry-limit',
    date: '2026-12-22',
    audience: 'secretary',
    title: "A show's total entry limit is enforced",
    body: 'When a show reaches its total limit, more entries are treated the same way as entries to a full class.',
    link: OPEN_SHOWS,
  },
  {
    id: 'waitlist-capacity',
    date: '2026-12-15',
    audience: 'secretary',
    title: 'Why a judge day is full',
    body: 'The Waitlist page explains how many spots each judge has for the day and what is using them.',
    link: OPEN_SHOWS,
  },
  {
    id: 'csv-columns',
    date: '2026-12-15',
    audience: 'secretary',
    title: 'Choose the columns in entry and financial downloads',
    body: 'When you export Entry Forms or the Financial summary, you can pick the columns, and your choice is remembered.',
  },
  {
    id: 'show-tools-menu',
    date: '2026-12-15',
    audience: 'secretary',
    title: 'The same Show tools menu on every show tab',
    body: 'Messages, entry limits, entry fees and reports are in one menu, whichever tab you are on.',
  },
  {
    id: 'waitlist-limits',
    date: '2026-12-14',
    audience: 'secretary',
    title: 'Set a waitlist size and closing time',
    body: 'The premium states both, and the app enforces them.',
  },
  {
    id: 'class-fee-grid',
    date: '2026-12-14',
    audience: 'secretary',
    title: 'Set class fees in one place',
    body: 'When you create a show, give each class its own fee, or set every class to one fee.',
  },
  {
    id: 'ribbon-counts',
    date: '2026-12-14',
    audience: 'secretary',
    title: 'Ribbon counts report',
    body: 'See how many ribbons to order and pack after a show. You will find it in Show tools.',
  },
  {
    id: 'clone-asks-first',
    date: '2026-12-12',
    audience: 'secretary',
    title: 'Copying a show asks before replacing your work',
    body: 'If you have typed a name or fees, choosing an old show to copy now asks before changing them.',
  },
  {
    id: 'random-draw-findable',
    date: '2026-12-23',
    audience: 'secretary',
    title: 'The random draw is easier to find',
    body: 'Open it from Show tools. Needs Attention also reminds you once the draw period ends.',
  },
  {
    id: 'new-dog-page',
    date: '2026-12-22',
    audience: 'exhibitor',
    title: 'A new page for each of your dogs',
    body: "Your dog's page now has tabs for Overview, Shows, Titles and Records.",
    link: { label: 'Open My Dogs', to: '/dogs' },
  },
  {
    id: 'my-shows-today',
    date: '2026-12-21',
    audience: 'exhibitor',
    title: 'My Shows starts with today',
    body: "On a show day, your dogs' next runs are at the top, and you can check in from there if the show allows self check-in.",
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'my-shows-results',
    date: '2026-12-21',
    audience: 'exhibitor',
    title: 'Results after a show',
    body: "For a week after a show ends, My Shows lists your dogs' results together.",
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'class-progress',
    date: '2026-12-15',
    audience: 'exhibitor',
    title: 'See how far along your class is',
    body: 'On show day, open Ringside from My Shows. Your dogs today can show how many dogs in your next class have finished.',
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'note-to-secretary',
    date: '2026-12-15',
    audience: 'exhibitor',
    title: 'Send the secretary a note with your entry',
    body: 'There is now an optional note box on the payment step.',
  },
  {
    id: 'fee-lines',
    date: '2026-12-15',
    audience: 'exhibitor',
    title: 'Checkout fees shown separately',
    body: 'Card processing and the myK9Show fee each have their own line with the exact amount.',
  },
  {
    id: 'copy-classes',
    date: '2026-12-15',
    audience: 'exhibitor',
    title: 'Pick classes once for all trials',
    body: 'When you enter, you can apply your classes to every trial or copy the previous trial.',
  },
  {
    id: 'ring-number',
    date: '2026-12-21',
    audience: 'judge',
    title: 'Ring shown on your classes',
    body: 'When the secretary gives a class a ring, it shows on the class card.',
  },
  {
    id: 'passcode-pause-lift',
    date: '2026-12-24',
    audience: 'secretary',
    title: 'Allow sign-ins again after wrong codes',
    body: 'If too many wrong access codes pause a network, Access codes shows it and you can allow sign-ins again, up to 3 times a day.',
    link: OPEN_SHOWS,
  },
  {
    id: 'contact-details-owner',
    date: '2026-12-24',
    audience: 'secretary',
    title: 'Contact details belong to the account holder',
    body: "You can edit a person's contact details only if they have no sign-in. People with a sign-in correct their own.",
  },
  {
    id: 'club-approval-first',
    date: '2026-12-24',
    audience: 'secretary',
    title: 'New clubs wait for approval',
    body: "Until myK9Show approves your club, you can set up draft shows, but you can't send show emails to others or add judge qualifications.",
  },
  {
    id: 'before-trial-packet',
    date: '2026-12-24',
    audience: 'secretary',
    title: 'Before-trial packet is easier to find',
    body: 'It is now in Reports and in Show tools.',
    link: OPEN_SHOWS,
  },
  {
    id: 'fix-registered-name',
    date: '2026-12-24',
    audience: 'secretary',
    title: 'Fix a registered name while adding an entry',
    body: 'Edit Dog now lets you correct the registered name.',
  },
  {
    id: 'show-page-four-tabs',
    date: '2026-12-24',
    audience: 'exhibitor',
    title: 'A show page has four tabs',
    body: 'My Entries, Schedule, Results and Show Info.',
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'show-schedule',
    date: '2026-12-24',
    audience: 'exhibitor',
    title: 'A new Schedule',
    body: 'See one day and trial at a time, search by element, level or judge, or show only your classes.',
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'gate-calls',
    date: '2026-12-24',
    audience: 'exhibitor',
    title: 'Gate calls at the top of My Shows',
    body: 'When your dog is called to the gate or is in the ring, My Shows says so first.',
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'upcoming-shows-open',
    date: '2026-12-24',
    audience: 'exhibitor',
    title: 'Upcoming shows open in place',
    body: 'With several coming up, tap one to open it. A balance due still shows while it is closed.',
    link: OPEN_MY_SHOWS,
  },
  {
    id: 'sign-out-notifications',
    date: '2026-12-24',
    audience: 'exhibitor',
    title: 'Signing out turns off notifications',
    body: 'Signing out now turns off notifications on that device.',
  },
];
