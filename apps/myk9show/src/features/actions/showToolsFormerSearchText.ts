import type { AppAction } from './actionRegistry';

/**
 * MYK9-3660 shortened or removed rows' second lines. Search read those words too, so each row keeps
 * its former line as a search alias: "open spots", "armband" or "policies" still finds it.
 */
const FORMER_SECOND_LINES: Readonly<Record<string, string>> = {
  'show-tool-entry-forms': 'Every form, with filters',
  'show-tool-unpaid-entries': 'Entries with a balance due',
  'show-tool-random-draw': 'Check the draw entries and run the draw',
  'show-tool-entry-list-waitlist': 'Offer open spots',
  'show-tool-entry-list-move-ups': 'Move-up requests to review',
  'show-tool-entry-list-pulls': 'Dogs pulled from classes, and their refunds',
  'show-tool-check-in-desk': 'Look up exhibitors by name, dog or armband and check them in',
  'show-tool-access-codes': 'Judge and ringside entry codes',
  'show-tool-post-results': 'Open Show Desk to post and print a class',
  'show-tool-message-exhibitors': "Send a message or email to this show's exhibitors",
  'show-tool-sent-messages': "Read this show's messages and replies",
  'show-tool-judges': 'Assign judges to trials',
  'show-tool-entry-limits': 'Daily limit per judge, and the waitlist that follows',
  'show-tool-run-order': 'Run or armband order',
  'show-tool-before-trial-packet':
    'Judge, check-in and score sheets by trial. Your emergency backup',
  'show-tool-late-entry': 'After entries have closed',
  'show-settings': 'Dates, venue, policies, waivers, and premium',
};

export function withFormerSecondLine(action: AppAction): AppAction {
  const former = FORMER_SECOND_LINES[action.id];
  return former ? { ...action, aliases: [...(action.aliases ?? []), former] } : action;
}
