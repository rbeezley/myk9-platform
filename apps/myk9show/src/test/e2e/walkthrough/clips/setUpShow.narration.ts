import type { ClipLines } from '../clipRecorder';

/**
 * Everything clip 1 says and shows, in one place (MYK9-2935). Captions follow the secretary
 * guide's "1 · Create a show, its trials, and its classes" and "2 · Publish the show"
 * (docs/user-guides/secretary-guide.md); change the guide and these together.
 */
const DETAILS = 'Step 1 of 4 · Show details';

export const SET_UP_SHOW_LINES = {
  intro: {
    step: 'Set up a show',
    text: 'Add Show walks you through four steps: details, trials, classes, review.',
  },
  name: {
    step: DETAILS,
    text: 'Start with the show name. The organization and host club are already filled in.',
  },
  venue: {
    step: DETAILS,
    text: 'Type the venue address. Then locate it, or click the map to place the pin.',
  },
  dates: { step: DETAILS, text: 'Choose the show dates, then the entry period.' },
  fees: { step: DETAILS, text: 'Set the entry fees.' },
  people: {
    step: DETAILS,
    text: 'Pick the show chair and add the judges. You are already the secretary.',
  },
  trials: {
    step: 'Step 2 of 4 · Trials',
    text: 'Add each trial with its type, AKC event number and start time.',
  },
  classes: {
    step: 'Step 3 of 4 · Classes',
    text: 'Tick the classes you are offering. Select All adds a whole element.',
  },
  review: {
    step: 'Step 4 of 4 · Review',
    text: 'Check everything on the review page, then add the show.',
  },
  created: {
    step: 'Step 4 of 4 · Review',
    text: 'Show created. Open Review & Publish to see what is left.',
  },
  publish: {
    step: 'Before entries can open',
    text: 'The Show Desk lists what you still need before you can publish and open entries.',
  },
} satisfies ClipLines<string>;

export type SetUpShowKey = keyof typeof SET_UP_SHOW_LINES;
