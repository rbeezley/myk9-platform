import { createContext, useContext, type ReactNode } from 'react';

/**
 * Fields the Edit class form owns but the Show day card places (MYK9-2856): the form supplies
 * them, the cockpit's settings grid renders them beside Status and Judge.
 */
export interface ClassFormSlots {
  judge?: ReactNode;
  ring?: ReactNode;
  judgingTime?: ReactNode;
  timeLimit?: ReactNode;
  /** The judge picked in the form's own field, when the form owns the judge (a started class). */
  judgeId?: string;
}

export const ClassFormSlotsContext = createContext<ClassFormSlots>({});

export const useClassFormSlots = () => useContext(ClassFormSlotsContext);

/** Edit class's field labels read like the Show day card's: sentence case, not capitals. */
export const CLASS_FIELD_LABEL = 'text-sm font-semibold normal-case tracking-normal';
