import type { WalkedPage } from './guideExhibitorPages';

/**
 * MYK9-2415: the judge's screens the rendered-text walk records, in the order a judge reaches them
 * (dashboard, Ringside, a show's class list, a class's entries, the scoresheet). Each is checked
 * against the address it must be on and text only it shows, as the exhibitor pages are. The show
 * and class ids hold the day's date in the seed, so addresses are matched by pattern.
 * The walk stops at Score Confirmation and never taps Confirm & Submit.
 */
export const JUDGE_SCREENS: readonly (WalkedPage & { screen: string })[] = [
  {
    screen: 'judge: dashboard',
    path: '/judge/dashboard',
    expects: /^Open Ringside Scoring$/i,
  },
  {
    screen: 'judge: Ringside, pick a show',
    path: '/at-show',
    expects: /^Pick a show to step into the ring\.$/i,
  },
  {
    screen: 'judge: show class list',
    path: '/at-show/:showId',
    pathPattern: /^\/at-show\/[^/]+$/,
    expects: /^Your ring$/i,
  },
  {
    screen: 'judge: class entries, Pending',
    path: '/at-show/:showId/class/:classId',
    pathPattern: /^\/at-show\/[^/]+\/class\/[^/]+$/,
    expects: /^Pending$/i,
  },
  {
    screen: 'judge: class entries, Completed',
    path: '/at-show/:showId/class/:classId',
    pathPattern: /^\/at-show\/[^/]+\/class\/[^/]+$/,
    expects: /^Completed$/i,
  },
  {
    screen: 'judge: scoresheet',
    path: '/at-show/:showId/class/:classId/score/:entryId',
    pathPattern: /^\/at-show\/[^/]+\/class\/[^/]+\/score\/[^/]+$/,
    expects: /^Max( Time)?: /i,
  },
  {
    screen: 'judge: sign-in page, signed in',
    path: '/sign-in',
    expects: /^You are signed in$/i,
  },
  {
    screen: 'judge: join a show with a passcode',
    path: '/at-show',
    expects: /^Enter a show passcode$/i,
  },
];

/** The results a judge can choose on the scoresheet, each recorded as its own screen. */
export const JUDGE_RESULTS = ['Qualified', 'NQ', 'Absent', 'Excused', 'DQ'] as const;
