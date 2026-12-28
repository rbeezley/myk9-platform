import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

/** A card with its own Save that holds typing nothing has saved yet. */
export interface UnsavedCard {
  /** What the card is called on screen. */
  label: string;
  /** How the person saves it; Save Changes never does. */
  how: string;
  /** The first control in the card, to scroll and move focus to. */
  target: () => HTMLElement | null;
}

type ReportCard = (id: string, card: UnsavedCard | null) => void;

const OWN_BUTTON = 'Use the Save button there; Save Changes does not save it.';

export const UnsavedCardsContext = createContext<ReportCard | null>(null);

/** The panel's side: what is unsaved right now, and the reporter its cards call. */
export function useUnsavedCardList(): [UnsavedCard[], ReportCard] {
  const [cards, setCards] = useState<ReadonlyMap<string, UnsavedCard>>(new Map());
  const report = useCallback<ReportCard>((id, card) => {
    setCards(current => {
      const next = new Map(current);
      if (card) next.set(id, card);
      else next.delete(id);
      return next;
    });
  }, []);
  return [[...cards.values()], report];
}

/**
 * MYK9-3680: a card that saves itself tells the panel around it that it holds unsaved typing, so
 * leaving asks first. Outside a panel that listens (the club page) this does nothing. Put the
 * returned ref on the card's outer element.
 */
export function useReportUnsavedCard(dirty: boolean, label: string, how = OWN_BUTTON) {
  const report = useContext(UnsavedCardsContext);
  const id = useId();
  const node = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!report || !dirty) return;
    report(id, {
      label,
      how,
      target: () =>
        node.current?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled])'
        ) ?? null,
    });
    return () => report(id, null);
  }, [report, id, dirty, label, how]);
  return useCallback((element: HTMLElement | null) => {
    node.current = element;
  }, []);
}
