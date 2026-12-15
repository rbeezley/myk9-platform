/**
 * MYK9-3095: the note to the secretary an exhibitor is typing on the Payment step, per sign-in
 * and show (so a second account on the same device never sees the first one's words).
 *
 * Client state shared by two places that never render together: the field on the Payment step
 * writes it, and the wizard's submit (`saveExhibitorNoteDraft`) saves it right before anything is
 * filed or paid. A Zustand store, so the submit path reads it without being threaded through the
 * wizard's props.
 */
import { create } from 'zustand';
import { queryClient } from '@/lib/queryClient';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  EXHIBITOR_NOTE_MAX_LENGTH,
  EXHIBITOR_NOTE_SAVE_FAILED_MESSAGE,
  EXHIBITOR_NOTE_TOO_LONG_MESSAGE,
  saveOwnExhibitorNote,
} from './exhibitorNotes';

export interface ExhibitorNoteDraft {
  /** What the field shows. */
  text: string;
  /** The note the server holds, once read or saved; null for none. */
  saved: string | null;
  /** True once the server's note is known (read or saved), so a blank field may remove it. */
  known: boolean;
  /** True once she has typed in the field, so a late read never overwrites her words. */
  edited: boolean;
}

/** Drafts are kept per sign-in and show. */
export function exhibitorNoteDraftKey(userId: string, showId: string): string {
  return `${userId}:${showId}`;
}

interface ExhibitorNoteDraftState {
  drafts: Record<string, ExhibitorNoteDraft>;
  /** The field typed. */
  setText: (key: string, text: string) => void;
  /** The server answered with her note: fill the field unless she has already typed. */
  setLoaded: (key: string, saved: string | null) => void;
  setSaved: (key: string, saved: string | null) => void;
}

const EMPTY: ExhibitorNoteDraft = { text: '', saved: null, known: false, edited: false };

export const useExhibitorNoteDraftStore = create<ExhibitorNoteDraftState>(set => ({
  drafts: {},
  setText: (key, text) =>
    set(state => ({
      drafts: {
        ...state.drafts,
        [key]: { ...(state.drafts[key] ?? EMPTY), text, edited: true },
      },
    })),
  setLoaded: (key, saved) =>
    set(state => {
      const current = state.drafts[key] ?? EMPTY;
      return {
        drafts: {
          ...state.drafts,
          [key]: {
            ...current,
            saved,
            known: true,
            text: current.edited ? current.text : (saved ?? ''),
          },
        },
      };
    }),
  setSaved: (key, saved) =>
    set(state => ({
      drafts: {
        ...state.drafts,
        [key]: { text: saved ?? '', saved, known: true, edited: false },
      },
    })),
}));

/** The draft for one sign-in and show, or an empty one. */
export function exhibitorNoteDraft(key: string): ExhibitorNoteDraft {
  return useExhibitorNoteDraftStore.getState().drafts[key] ?? EMPTY;
}

/**
 * Save the exhibitor's note for this show before her entry is filed or paid for. Saves nothing
 * when the note did not change, and never removes a note it has not read (a failed read leaves an
 * untouched blank field meaning "no change"). Throws a worded `PlainEntryError`: nothing has been
 * filed or charged yet, so she can simply submit again.
 */
export async function saveExhibitorNoteDraft(userId: string, showId: string): Promise<void> {
  const key = exhibitorNoteDraftKey(userId, showId);
  const draft = exhibitorNoteDraft(key);
  const text = draft.text.trim();
  if (draft.known ? text === (draft.saved ?? '') : text === '') return;
  if (text.length > EXHIBITOR_NOTE_MAX_LENGTH) {
    throw new PlainEntryError(EXHIBITOR_NOTE_TOO_LONG_MESSAGE);
  }
  let saved: string | null;
  try {
    saved = await saveOwnExhibitorNote(showId, text);
  } catch (error) {
    console.error('Saving the note to the secretary failed:', error);
    throw new PlainEntryError(EXHIBITOR_NOTE_SAVE_FAILED_MESSAGE);
  }
  useExhibitorNoteDraftStore.getState().setSaved(key, saved);
  // The Payment field re-reads its cached note when she comes back; keep it on the saved value so
  // a stale read can't put back a note she just changed or removed.
  queryClient.setQueriesData<string | null>({ queryKey: ['exhibitor-note', 'own', showId] }, saved);
}
