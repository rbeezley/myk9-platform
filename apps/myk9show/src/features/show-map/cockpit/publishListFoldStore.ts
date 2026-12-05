import { create } from 'zustand';

/**
 * MYK9-2775: from a show's start date on, Show Desk folds the "Before you publish" list away so
 * the class entries stay above the fold, and the header's "premium list not yet published" note
 * becomes the link that opens it. The list says when it is folded (and has something to show);
 * the note opens it. Both carry the show id, so a list left folded on one show never redirects
 * another show's note.
 */
interface PublishListFoldState {
  /** The show whose list is folded and has items, or null. */
  foldedShowId: string | null;
  /** The show whose folded list the secretary opened, or null. */
  openShowId: string | null;
  setFolded: (showId: string, folded: boolean) => void;
  open: (showId: string) => void;
}

export const usePublishListFoldStore = create<PublishListFoldState>(set => ({
  foldedShowId: null,
  openShowId: null,
  setFolded: (showId, folded) =>
    set(state =>
      folded
        ? { foldedShowId: showId }
        : state.foldedShowId === showId
          ? { foldedShowId: null, openShowId: null }
          : {}
    ),
  open: showId => set({ openShowId: showId }),
}));
