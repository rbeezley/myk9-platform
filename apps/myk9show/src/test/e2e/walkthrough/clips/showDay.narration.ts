import type { ClipLines } from '../clipRecorder';

/**
 * Everything clip 3 says and shows, in one place (MYK9-2935). Captions follow the secretary
 * guide's "18 · Check dogs in", "20 · Enter results from paper scoresheets" and "23 · Post
 * results to exhibitors" (docs/user-guides/secretary-guide.md); change the guide and these
 * together.
 */
export const SHOW_DAY_LINES = {
  intro: {
    step: 'Show-day check-in to results',
    text: "The Show Desk lists every class in today's trial. Pick the one running next.",
  },
  checkIn: {
    step: 'Step 1 of 4 · Check in',
    text: 'As each dog arrives, tap its check-in status and choose Checked-in.',
  },
  openScoring: {
    step: 'Step 2 of 4 · Open scoring',
    text: 'When the class runs, open its menu and choose Score this class.',
  },
  score: {
    step: 'Step 3 of 4 · Score',
    text: 'Tap a dog, then tap its result. Q means qualified.',
  },
  time: {
    step: 'Step 3 of 4 · Score',
    text: 'Type the search time as digits. 4231 saves as 0:42.31.',
    narration:
      'Type the search time as digits. Forty-two thirty-one saves as forty-two seconds and thirty-one hundredths.',
  },
  nextDog: { step: 'Step 3 of 4 · Score', text: 'Same for the next dog. The last dog uses Save.' },
  back: { step: 'Step 4 of 4 · Results', text: 'Both dogs are scored. Go back to the show.' },
  placements: {
    step: 'Step 4 of 4 · Results',
    text: "Placements appear in order. When they match the judge's sheets, Post and print results.",
  },
  finish: {
    step: 'Step 4 of 4 · Results',
    text: 'The Finish tab tracks what is left: posting, judge initials and the AKC submission.',
  },
} satisfies ClipLines<string>;

export type ShowDayKey = keyof typeof SHOW_DAY_LINES;
