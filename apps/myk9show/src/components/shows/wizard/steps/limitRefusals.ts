import { create } from 'zustand';

/**
 * Limit boxes whose last entry was refused (0, too large) and still show the refusal (MYK9-3043).
 * Next on the Limits step reads this, so a secretary who clicks Next straight from a refused box
 * sees the message instead of leaving it behind on an unmounted step. Not persisted.
 */
interface LimitRefusalsState {
  refusals: Readonly<Record<string, string>>;
  setRefusal: (id: string, message: string | null) => void;
}

export const useLimitRefusals = create<LimitRefusalsState>(set => ({
  refusals: {},
  setRefusal: (id, message) =>
    set(state => {
      if ((state.refusals[id] ?? null) === message) return state;
      const { [id]: _removed, ...rest } = state.refusals;
      return { refusals: message === null ? rest : { ...rest, [id]: message } };
    }),
}));

export const limitRefusalIssues = () =>
  Object.entries(useLimitRefusals.getState().refusals).map(([field, message]) => ({
    field,
    message,
  }));
