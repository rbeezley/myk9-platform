/**
 * Where each mock show step is explained in the help guides (MYK9-2869).
 *
 * A tester should try to find a step on their own first, so the page shows only a quiet
 * "Stuck? See the guide" link. A step missing from this map has no guide section that
 * answers it; each of those has its own docs issue. Add its entry when the guide gains
 * the section. `mockShowGuideLinks.test.ts` fails if an anchor here is not a heading in
 * the guide.
 *
 * INTENT: temporary with the rest of this folder; delete it when the first real show has run.
 */
import { helpUrl, type HelpGuideSlug } from '@/lib/help';

interface GuideSection {
  guide: HelpGuideSlug;
  /** The heading's slug on the help site. */
  anchor: string;
}

const secretary = (anchor: string): GuideSection => ({ guide: 'secretary-guide', anchor });
const exhibitor = (anchor: string): GuideSection => ({ guide: 'exhibitor-guide', anchor });
const judge = (anchor: string): GuideSection => ({ guide: 'judge-steward-guide', anchor });

const CREATE_SHOW = secretary('1--create-a-show-its-trials-and-its-classes');
const PUBLISH = secretary('2--publish-the-show');
const EDIT_SHOW = secretary('3--edit-a-show-or-reassign-a-judge');
const APPROVE_ENTRIES = secretary('4--approve-or-accept-online-entries');
const MAIL_IN = secretary('5--add-a-mail-in-entry');
const LATE_ENTRY = secretary('6--take-a-late-or-walk-in-entry-on-show-day');
const WAITLIST = secretary('7--manage-the-waitlist');
const PULLS = secretary('8--handle-pulls-withdrawals-and-refunds');
const PAYMENTS = secretary('10--payments');
const SHOW_READY = secretary('check-the-show-is-ready');
const CHECK_IN_SHEETS = secretary('12--print-check-in-sheets');
const SCORESHEETS = secretary('13--print-scoresheets');
const ACCESS_CODES = secretary('15--ringside-access-codes');
const RUN_CLASS = secretary('17--run-a-class-status-start-time-delays');
const CHECK_IN = secretary('18--check-dogs-in');
const CHANGE_CLASS = secretary('19--change-a-dogs-class');
const PAPER_SCORES = secretary('20--enter-results-from-paper-scoresheets');
const PRINT_RESULTS = secretary('22--print-the-results-sheet');
const POST_RESULTS = secretary('23--post-results-to-exhibitors');
const SUBMIT = secretary('24--submit-results-to-the-registry');
const REPORTS = secretary('25--registry-reports');
const CLOSE_OUT = secretary('26--close-out-the-show');
const JUDGES_RECORD = secretary('the-judges-record');

/** Keyed by step id. No entry means no guide section answers that step yet. */
export const MOCK_SHOW_GUIDE_SECTIONS: Readonly<Record<string, GuideSection>> = {
  // Task 1. No section for 1.6 (starting armband number) or 1.8 (read the show against the premium).
  '1.1': CREATE_SHOW,
  '1.2': CREATE_SHOW,
  '1.3': CREATE_SHOW,
  '1.4': CREATE_SHOW,
  '1.5': CREATE_SHOW,
  '1.7': WAITLIST,
  // Task 2. No section for 2.4 (the show's own link, seen signed out).
  '2.1': PUBLISH,
  '2.2': PUBLISH,
  '2.3': PUBLISH,
  // Task 3. No section for 3.8 (an owner already in) or 3.9 (adding up the fees).
  '3.1': MAIL_IN,
  '3.2': MAIL_IN,
  '3.3': MAIL_IN,
  '3.4': MAIL_IN,
  '3.5': MAIL_IN,
  '3.6': PAYMENTS,
  '3.7': PAYMENTS,
  // Task 4
  '4.1': exhibitor('section-2--create-an-account'),
  '4.2': exhibitor('section-3--add-your-dog'),
  '4.3': exhibitor('section-4--enter-a-show'),
  '4.4': exhibitor('section-4--enter-a-show'),
  '4.5': exhibitor('section-10--payments-and-receipts'),
  '4.6': APPROVE_ENTRIES,
  '4.7': exhibitor('emails-youll-get'),
  // Task 5
  '5.1': MAIL_IN,
  '5.2': exhibitor('section-4--enter-a-show'),
  '5.3': exhibitor('waitlists-are-free'),
  '5.4': APPROVE_ENTRIES,
  // Task 6. 6.6 is the club's own list, so it has none.
  '6.1': CHANGE_CLASS,
  '6.2': PULLS,
  '6.3': WAITLIST,
  '6.4': PULLS,
  '6.5': EDIT_SHOW,
  '6.7': exhibitor('section-5--track-your-entry'),
  // Task 7. 7.2 links to the check-in sheet only: the catalog is not explained. No section for 7.3 (armband labels).
  '7.1': SCORESHEETS,
  '7.2': CHECK_IN_SHEETS,
  '7.4': ACCESS_CODES,
  '7.5': SHOW_READY,
  // Task 8. No section for 8.3 (marking a dog absent).
  '8.1': SHOW_READY,
  '8.2': CHECK_IN,
  '8.4': LATE_ENTRY,
  '8.5': judge('get-into-ringside'),
  '8.6': judge('score-a-dog'),
  '8.7': judge('when-the-internet-drops'),
  '8.8': judge('when-the-internet-drops'),
  '8.9': RUN_CLASS,
  // Task 9
  '9.1': judge('fix-a-score-you-already-saved'),
  '9.2': judge('fix-a-score-you-already-saved'),
  // Task 10
  '10.1': RUN_CLASS,
  '10.3': PAPER_SCORES,
  // Task 11
  '11.1': PAPER_SCORES,
  '11.3': POST_RESULTS,
  '11.4': JUDGES_RECORD,
  '11.5': PRINT_RESULTS,
  // Task 12. 12.2 and 12.3 link to the reports list, which names the reports but does not walk through them.
  '12.1': CLOSE_OUT,
  '12.2': REPORTS,
  '12.3': REPORTS,
  '12.4': SUBMIT,
  '12.5': CLOSE_OUT,
};

/** The help site link for a step, or null when no guide section answers it. */
export function guideUrlForStep(stepId: string): string | null {
  const section = MOCK_SHOW_GUIDE_SECTIONS[stepId];
  return section ? helpUrl(section.guide, section.anchor) : null;
}
