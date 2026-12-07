import { create } from 'zustand';

interface WaitlistSpotDismissalState {
  dismissed: ReadonlySet<string>;
  dismiss: (key: string) => void;
}

/** The key of one question: a class's open spot and the dog next in line for it. */
export const waitlistSpotKey = (classId: string, nextEntryId: string) =>
  `${classId}:${nextEntryId}`;

/**
 * Open spots whose "offer it?" question the secretary put away with "Not now" (MYK9-2834). Held
 * outside the card, like the check-in card's, so it survives the panel being redrawn. Lasts until
 * the page is reloaded. The key names the dog next in line: when someone else comes to the front
 * of the line, or the spot is offered, it is a new question.
 */
export const useWaitlistSpotDismissalStore = create<WaitlistSpotDismissalState>(set => ({
  dismissed: new Set(),
  dismiss: key => set(state => ({ dismissed: new Set(state.dismissed).add(key) })),
}));
