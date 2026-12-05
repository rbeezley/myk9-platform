import { create } from 'zustand';

/**
 * MYK9-2775: from a show's start date on, Show Desk folds the "Before you publish" list away so
 * the class entries stay above the fold, and the header's "premium list not yet published" note
 * opens it. The note says when it is showing; the list folds away only then (otherwise it keeps a
 * one-line disclosure of its own), and says so; the note's first click opens it. Every field
 * carries the show id, so one show's state never steers another show's note.
 */
interface PublishListFoldState {
  /** The show whose header shows the premium note, or null. */
  premiumNoteShowId: string | null;
  /** The show whose list is folded away behind that note, or null. */
  foldedShowId: string | null;
  /** The show whose folded list the secretary opened from the note, or null. */
  openShowId: string | null;
  setPremiumNote: (showId: string, showing: boolean) => void;
  setFolded: (showId: string, folded: boolean) => void;
  open: (showId: string) => void;
}

const clearIf = (current: string | null, showId: string) => (current === showId ? null : current);

export const usePublishListFoldStore = create<PublishListFoldState>(set => ({
  premiumNoteShowId: null,
  foldedShowId: null,
  openShowId: null,
  setPremiumNote: (showId, showing) =>
    set(state => ({
      premiumNoteShowId: showing ? showId : clearIf(state.premiumNoteShowId, showId),
    })),
  setFolded: (showId, folded) =>
    set(state =>
      folded
        ? { foldedShowId: showId }
        : {
            foldedShowId: clearIf(state.foldedShowId, showId),
            openShowId: clearIf(state.openShowId, showId),
          }
    ),
  open: showId => set({ openShowId: showId }),
}));
