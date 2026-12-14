import { create } from 'zustand';

/**
 * Limit boxes whose last entry was refused (0, too large) and still show the refusal (MYK9-3043).
 * Next on the Limits step reads this, so a secretary who clicks Next straight from a refused box
 * sees the message instead of leaving it behind on an unmounted step. A refusal outlives its box
 * (the accordion unmounts closed trials) and ends when the box is corrected, a bulk change
 * (Fill, Copy, Clear all, Undo) rewrites the limits, or the Limits step closes. Not persisted.
 */
interface LimitRefusalsState {
  refusals: Readonly<Record<string, string>>;
  setRefusal: (id: string, message: string | null) => void;
  clearAll: () => void;
}

export const useLimitRefusals = create<LimitRefusalsState>(set => ({
  refusals: {},
  setRefusal: (id, message) =>
    set(state => {
      if ((state.refusals[id] ?? null) === message) return state;
      const { [id]: _removed, ...rest } = state.refusals;
      return { refusals: message === null ? rest : { ...rest, [id]: message } };
    }),
  clearAll: () =>
    set(state => (Object.keys(state.refusals).length === 0 ? state : { refusals: {} })),
}));

export const clearLimitRefusals = () => useLimitRefusals.getState().clearAll();

export const limitRefusalIssues = () =>
  Object.entries(useLimitRefusals.getState().refusals).map(([field, message]) => ({
    field,
    message,
  }));
