/**
 * MYK9-3656: the names of the setup jobs, shared by the Show Desk card and the Show tools rows so
 * a secretary reads the same words in both places.
 */
export const SETUP_SHORTCUT_NAMES = {
  judges: 'Judges',
  officials: 'Officials',
  trials: 'Trials and classes',
  entryDates: 'Entry dates',
  fees: 'Entry fees',
  entryLimit: 'Show entry limit',
  premium: 'Premium list',
  venue: 'Venue and policies',
} as const;

/** `?setup=open` on Show Desk opens the card, even when it was hidden. */
export const SETUP_CARD_PARAM = 'setup';
