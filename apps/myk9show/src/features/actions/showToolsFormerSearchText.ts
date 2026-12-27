import type { AppAction } from './actionRegistry';

/**
 * What a row's second line used to say, and the phrases people took from it (MYK9-3660 shortened or
 * removed those lines, and search read them). The one place for retired wording: each entry is an
 * exact search alias, so typing it still opens that row first. `showToolsFormerSearchText.test.ts`
 * holds every entry to that.
 */
export const FORMER_SEARCH_TEXT: Readonly<Record<string, readonly string[]>> = {
  'show-tool-entry-forms': ['Every form, with filters'],
  'show-tool-unpaid-entries': ['Entries with a balance due'],
  'show-tool-random-draw': ['Check the draw entries and run the draw'],
  'show-tool-entry-list-waitlist': ['Offer open spots'],
  'show-tool-entry-list-move-ups': ['Move-up requests to review'],
  'show-tool-entry-list-pulls': ['Dogs pulled from classes, and their refunds'],
  'show-tool-check-in-desk': [
    'Look up exhibitors by name, dog or armband and check them in',
    'look up exhibitor',
  ],
  'show-tool-access-codes': ['Judge and ringside entry codes'],
  'show-tool-post-results': ['Open Show Desk to post and print a class'],
  'show-tool-message-exhibitors': ["Send a message or email to this show's exhibitors"],
  'show-tool-sent-messages': ["Read this show's messages and replies", "this show's messages"],
  'show-tool-judges': ['Assign judges to trials'],
  'show-tool-entry-limits': ['Daily limit per judge, and the waitlist that follows'],
  'show-tool-run-order': ['Run or armband order'],
  'show-tool-before-trial-packet': [
    'Judge, check-in and score sheets by trial. Your emergency backup',
  ],
  'show-add-mail-in-entry': ['After entries have closed'],
  'show-settings': [
    'Dates, venue, policies, and premium',
    'Dates, venue, policies, waivers, and premium',
  ],
};

export function withFormerSearchText(action: AppAction): AppAction {
  const former = FORMER_SEARCH_TEXT[action.id];
  return former ? { ...action, aliases: [...(action.aliases ?? []), ...former] } : action;
}
