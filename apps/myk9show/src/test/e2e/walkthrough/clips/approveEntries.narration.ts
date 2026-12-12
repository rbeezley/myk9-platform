import type { ClipLines } from '../clipRecorder';

/**
 * Everything clip 2 says and shows, in one place (MYK9-2935). Captions follow the secretary
 * guide's "4 · Approve or accept online entries", "10 · Payments" and "11 · Set the run order"
 * (docs/user-guides/secretary-guide.md); change the guide and these together.
 */
const TITLE = 'Approve entries and build the run order';

export const APPROVE_ENTRIES_LINES = {
  intro: { step: TITLE, text: 'New entries wait for you on the Entry Forms tab.' },
  open: {
    step: 'Step 1 of 3 · Review',
    text: 'Open a form that needs review. Three entries are waiting.',
  },
  accept: {
    step: 'Step 1 of 3 · Review',
    text: 'Accept the entries. Each one gets its armband number.',
  },
  payment: {
    step: 'Step 2 of 3 · Payment',
    text: 'Entries paid at the desk? Record the cash or check payment.',
  },
  runOrder: {
    step: 'Step 3 of 3 · Run order',
    text: 'Now build the run order. Open the Show Desk.',
  },
  sortMenu: {
    step: 'Step 3 of 3 · Run order',
    text: 'Open the class menu and choose Auto-sort run order.',
  },
  sortChoice: {
    step: 'Step 3 of 3 · Run order',
    text: 'Pick Random for a draw, or sort by armband number.',
  },
  done: {
    step: 'Step 3 of 3 · Run order',
    text: 'The run order is set. Drag a dog to change its place.',
  },
} satisfies ClipLines<string>;

export type ApproveEntriesKey = keyof typeof APPROVE_ENTRIES_LINES;
