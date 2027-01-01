import type { ClipLines } from '../clipRecorder';

/**
 * Everything clip 1 says and shows, in one place (MYK9-2935). Captions follow the secretary
 * guide's "1 · Create a show, its trials, and its classes" and "2 · Publish the show"
 * (docs/user-guides/secretary-guide.md); change the guide and these together.
 */
const BASICS = 'Step 2 of 8 · Basics';

export const SET_UP_SHOW_LINES = {
  intro: {
    step: 'Set up a show',
    text: 'Add Show walks you through eight steps: start, basics, entries, officials, trials, classes, limits, review.',
  },
  name: {
    step: BASICS,
    text: 'Start with the show name. The organization and host club are already filled in.',
  },
  venue: {
    step: BASICS,
    text: 'Type the venue address. Then locate it, or click the map to place the pin.',
  },
  dates: { step: BASICS, text: 'Choose the show dates.' },
  entries: {
    step: 'Step 3 of 8 · Entries',
    text: 'Choose the entry period and set the entry fees.',
  },
  people: {
    step: 'Step 4 of 8 · Officials',
    text: 'Pick the trial chair and add the judges. You are already the secretary.',
  },
  trials: {
    step: 'Step 5 of 8 · Trials',
    text: 'Trial 1 is already on the show day. Add its AKC event number and start time.',
  },
  classes: {
    step: 'Step 6 of 8 · Classes',
    text: 'Tick the classes you are offering. Select All adds a whole element.',
  },
  limits: {
    step: 'Step 7 of 8 · Limits',
    text: 'Limits are optional. Leave them empty to keep the defaults, and set them later if you need to.',
  },
  review: {
    step: 'Step 8 of 8 · Review',
    text: 'Check everything on the review page, then add the show.',
  },
  created: {
    step: 'Step 8 of 8 · Review',
    text: 'Show created. Open Review & Publish to see what is left.',
  },
  publish: {
    step: 'Before entries can open',
    text: 'Needs Attention lists what is required before you can publish and open entries.',
  },
} satisfies ClipLines<string>;

export type SetUpShowKey = keyof typeof SET_UP_SHOW_LINES;
