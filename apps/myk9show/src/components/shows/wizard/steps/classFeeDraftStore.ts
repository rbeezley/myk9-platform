/**
 * Fee boxes holding text that is not a fee yet (MYK9-3044). A box never writes an invalid
 * amount to the wizard draft, so without this a Next click would advance on the old fee and
 * drop what she typed. Kept out of the persisted wizard store: it only lives while the
 * Classes step is on screen, and the grid clears it when it leaves.
 */
import { create } from 'zustand';

interface ClassFeeDraftState {
  /** Fee row key to the message shown beside that box. */
  invalid: Record<string, string>;
  setInvalid: (key: string, message: string | null) => void;
  clear: () => void;
}

export const useClassFeeDraftStore = create<ClassFeeDraftState>(set => ({
  invalid: {},
  setInvalid: (key, message) =>
    set(state => {
      if (message === null) {
        if (!(key in state.invalid)) return state;
        const invalid = { ...state.invalid };
        delete invalid[key];
        return { invalid };
      }
      return state.invalid[key] === message
        ? state
        : { invalid: { ...state.invalid, [key]: message } };
    }),
  clear: () => set({ invalid: {} }),
}));
