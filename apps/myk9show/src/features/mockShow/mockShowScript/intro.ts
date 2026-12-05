/** The rules, the short intro, the checklists and the closing words. Words are the owner's; keep them in step with docs/operations/mock-show-test-sheet.md. */
import type { MockShowStep } from './types';

export const MOCK_SHOW_KEEP_OPEN =
  'Keep this page open in its own tab, or on a tablet, while you work.';

/** The owner's video about this sheet (Unlisted on YouTube). The page and the sheet both link it. */
export const MOCK_SHOW_VIDEO = {
  lead: 'Watch first:',
  label: 'How the mock show test works (4 min 15 s)',
  href: 'https://youtu.be/fq2WyLGooLQ',
} as const;

export const MOCK_SHOW_RULES: readonly string[] = [
  'Do not type real email addresses, for exhibitors or for judges. The app sends real emails. Leave the email blank, or use your own.',
  'Pay only with the test card: 4242 4242 4242 4242, any future date, any three digits, any ZIP code.',
  'Send nothing to the registry. Download or print the results file. Do not press Send.',
];

export const MOCK_SHOW_HOW_IT_WORKS: readonly string[] = [
  'Do the steps in order and tick each one. Every step says what to do and what you should see. If you see something different, write it in the notes for that task and carry on.',
  "The steps say what to do, not where to click. Finding your way is part of the test. If you can't find something after five minutes, stop, write down what you were looking for, and call Richard.",
  'In your notes, say which screen you were on. The notes box takes words only, so send photos of the screen to Richard the way you usually reach him.',
  'You may see a few sample dogs and people that are not yours when you search. Ignore them.',
];

/** Ticked like steps, under ids b.1, b.2 and so on. */
export const MOCK_SHOW_BEFORE_YOU_START: readonly MockShowStep[] = [
  {
    id: 'b.1',
    text: "The past show's premium: every class, its judge, the fees.",
  },
  {
    id: 'b.2',
    text: 'Two or three whole classes picked from that show, with the entry form for every dog in them. Pick classes with at least six dogs each. One will be scored on a phone and one on paper.',
  },
  {
    id: 'b.3',
    text: "The judge's scoresheets for those classes: times, faults, qualified or not.",
  },
  {
    id: 'b.4',
    text: 'The results and placements Access gave you for those classes.',
  },
  {
    id: 'b.5',
    text: "A short list of what changed at that show: move-ups, scratches, dogs that didn't turn up, late entries, refunds.",
  },
  {
    id: 'b.6',
    text: 'A second email address of your own, to play an exhibitor.',
  },
  {
    id: 'b.7',
    text: 'The laptop and printer you take to shows, and a phone.',
  },
  {
    id: 'b.8',
    text: 'A helper from your club to play the judge in stage 2.',
  },
  {
    id: 'b.9',
    text: 'A date for your practice show day, agreed with Richard and your helper.',
  },
];

/** Task number 0 in the ticket mark: this section has its own ticket. */
export const MOCK_SHOW_CLUB_REQUEST_NOTE_PROMPT = 'How did asking for your club go?';

export const MOCK_SHOW_CLUB_REQUEST_STEPS: readonly MockShowStep[] = [
  {
    id: '0.1',
    text: 'I found where to add my club without asking anyone.',
  },
  {
    id: '0.2',
    text: 'I got an email saying my request was received.',
  },
  {
    id: '0.3',
    text: 'I got an email saying my club was approved.',
  },
  {
    id: '0.4',
    text: 'My club opened with me as its admin and secretary, and my home page pointed me to my first show.',
  },
];

export const MOCK_SHOW_CLOSING_QUESTIONS: readonly string[] = [
  'Would you run a real show on this? If not, what is the one thing that stops you?',
  "What did you expect to find and couldn't?",
  'Would your judges score on a phone after seeing it? What would they say?',
];

export const MOCK_SHOW_NOTE_PROMPTS: readonly string[] = [
  "Where you stopped and didn't know what to do next. The screen, and what you were looking for.",
  "Any word or message you didn't understand. Copy it exactly.",
  'Anything that looked wrong: a name, a number, a total, a time, a placement.',
  'Anything you had to do twice.',
  'Where paper or your Access program would have been quicker, and why.',
];
