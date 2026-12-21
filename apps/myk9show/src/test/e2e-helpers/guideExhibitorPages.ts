/**
 * MYK9-2415: the exhibitor pages the rendered-text walk records. Each names the address it must
 * stay on (a redirect or a sign-in bounce is not that page) and text only that page shows, so an
 * error page, an empty page or the wrong page fails the walk instead of landing in the record.
 * Each page is listed once, at the address it lands on: the dashboard and My entries redirect to
 * /exhibitor/entries, Profile, Account and Preferences to /account, and Browse shows to /shows.
 * Support is not listed: without a ticket the seed does not have, it shows "Ticket not found".
 */
export interface WalkedPage {
  path: string;
  /** For an address that holds an id: the pattern the final path must match, in place of `path`. */
  pathPattern?: RegExp;
  /** Text the page must show. */
  expects: RegExp;
}

export const EXHIBITOR_PAGES: readonly WalkedPage[] = [
  { path: '/exhibitor/entries', expects: /entry fees due|class entries/i },
  { path: '/exhibitor/payments', expects: /^What you owe and what you've paid online/i },
  { path: '/account', expects: /^Profile photo$/i },
  {
    path: '/exhibitor/analytics',
    expects: /^Performance analytics and statistics are coming soon/i,
  },
  { path: '/shows', expects: /^Accepting Entries$/i },
  // Desktop widths open the first dog beside the list (master-detail), so /dogs lands on /dogs/<id>.
  { path: '/dogs', pathPattern: /^\/dogs(\/[^/]+)?$/, expects: /^Dogs$/i },
  { path: '/clubs', expects: /^Clubs list$/i },
  { path: '/cart', expects: /^Nothing in your entry yet$/i },
];

const BROKEN = /not found|something went wrong|access denied|not authorized|sign in to continue/i;

/** True when the page is the one asked for, shows its text, and shows no error text. */
export function pageOpened(page: WalkedPage, finalPath: string, lines: readonly string[]): boolean {
  if (page.pathPattern ? !page.pathPattern.test(finalPath) : finalPath !== page.path) return false;
  if (lines.some(line => BROKEN.test(line))) return false;
  return lines.some(line => page.expects.test(line.trim()));
}
