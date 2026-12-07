import { create } from 'zustand';

interface CheckInDismissalState {
  dismissed: ReadonlySet<string>;
  dismiss: (classId: string) => void;
  reset: () => void;
}

/**
 * Classes whose "dogs aren't checked in" question the secretary put away with "Not now"
 * (MYK9-2829). Held outside the panel on purpose: Show Desk draws a class in different layouts, so
 * the entries table is rebuilt when she visits another class and comes back. Lasts until the page
 * is reloaded; the question itself is gone for good once the dogs are checked in.
 */
export const useCheckInDismissalStore = create<CheckInDismissalState>(set => ({
  dismissed: new Set(),
  dismiss: classId => set(state => ({ dismissed: new Set(state.dismissed).add(classId) })),
  reset: () => set({ dismissed: new Set() }),
}));
