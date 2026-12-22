/**
 * MYK9-2928: the screens the waitlist and closeout walk records, and the text each must show. Kept
 * apart from the walk (which needs the isolated database) so the expected-screen list and its unit
 * test can name them without importing a browser.
 */
export const WAITLIST_SCREENS = [
  { screen: 'exhibitor: register, full class', shows: /^Full: join waitlist$/ },
  { screen: 'exhibitor: register, class selected', shows: /^On your waitlist request$/ },
  { screen: 'exhibitor: register, waitlist payment', shows: /^Join waitlist$/ },
  // The offer in Needs your attention reads "Spot offered: <dog> in <class>" (MYK9-3294).
  { screen: 'exhibitor entries: waitlist offer', shows: /^Spot offered\b/ },
  { screen: 'exhibitor entries: Give up this spot?', shows: /^Give up this spot\?$/ },
] as const;

export const CLOSEOUT_SCREENS = [
  { screen: 'secretary: Close the show', shows: /^Before you close the show$/ },
  { screen: 'secretary: Close the show, dialog', shows: /^Close the show\?$/ },
  { screen: 'secretary: closed show', shows: /^Show closed$/ },
  { screen: 'secretary: Reopen show, dialog', shows: /^Reopen this show\?$/ },
] as const;

export const WAITLIST_SCREEN_NAMES: readonly string[] = WAITLIST_SCREENS.map(s => s.screen);
export const CLOSEOUT_SCREEN_NAMES: readonly string[] = CLOSEOUT_SCREENS.map(s => s.screen);
