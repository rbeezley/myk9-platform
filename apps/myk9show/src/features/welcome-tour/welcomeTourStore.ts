import { create } from 'zustand';

/** `note` is the "it is in Help" card left behind after the tour is turned down or skipped. */
export type TourPhase = 'idle' | 'tour' | 'note';

interface WelcomeTourState {
  phase: TourPhase;
  step: number;
  /** The show the open tour or note belongs to. */
  showId: string | null;
  start: (showId: string) => void;
  goTo: (step: number) => void;
  leaveNote: (showId: string) => void;
  end: () => void;
}

export const useWelcomeTourStore = create<WelcomeTourState>()(set => ({
  phase: 'idle',
  step: 0,
  showId: null,
  start: showId => set({ phase: 'tour', step: 0, showId }),
  goTo: step => set({ step }),
  leaveNote: showId => set({ phase: 'note', showId }),
  end: () => set({ phase: 'idle', step: 0, showId: null }),
}));
