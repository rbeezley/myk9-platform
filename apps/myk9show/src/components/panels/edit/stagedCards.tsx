import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

/** A card holding changes that the panel's Save Changes will write (MYK9-3697). */
export interface StagedCard {
  /** What the card is called on screen. */
  label: string;
  /** A stable name, for the few cards the panel has to know about. */
  name?: 'day-of-off' | undefined;
  /** The card's outer element: cards are written in page order. */
  node: () => HTMLElement | null;
  /** The first control in the card, to scroll and move focus to. */
  target: () => HTMLElement | null;
  /** Why this card cannot be saved as it stands, or null. Holds the whole Save. */
  problem: string | null;
  /** A change on the form that must be saved before this card can be: it is checked against it. */
  needsSaved?: SavedFirst | undefined;
  /** Writes what the card holds. Rejects when it did not save; the card says why. */
  save: () => Promise<unknown>;
}

export type SavedFirst = 'entry dates' | 'location';

type ReportCard = (id: string, card: StagedCard | null) => void;

export const StagedCardsContext = createContext<ReportCard | null>(null);

/** The panel's side: what is waiting to be saved, and the reporter its cards call. */
export function useStagedCardList(): [StagedCard[], ReportCard] {
  const [cards, setCards] = useState<ReadonlyMap<string, StagedCard>>(new Map());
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

/** Page order, so a card another one sits inside is written first. */
export function inPageOrder(cards: StagedCard[]): StagedCard[] {
  return [...cards].sort((a, b) => {
    const first = a.node();
    const second = b.node();
    if (!first || !second) return 0;
    return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

/** The first card that cannot be saved as it stands; it holds the whole Save. */
export function blockedCard(cards: StagedCard[]): StagedCard | undefined {
  return cards.find(card => card.problem);
}

/** Writes every card, one at a time; one that fails does not stop the rest. Returns the failures. */
export async function saveStagedCards(cards: StagedCard[]): Promise<StagedCard[]> {
  const failed: StagedCard[] = [];
  for (const card of cards) {
    try {
      await card.save();
    } catch {
      failed.push(card);
    }
  }
  return failed;
}

interface StagedCardOptions {
  dirty: boolean;
  label: string;
  save: () => Promise<unknown>;
  problem?: string | null;
  needsSaved?: SavedFirst | undefined;
  name?: 'day-of-off' | undefined;
}

/**
 * MYK9-3697: a card inside Edit show stages its changes and hands the panel a way to write them,
 * so the one Save Changes saves the whole page. Put `cardRef` on the card's outer element. `inPanel`
 * is false outside a panel that listens (the club page), where the card keeps its own Save.
 */
export function useStagedCard({
  dirty,
  label,
  save,
  problem = null,
  needsSaved,
  name,
}: StagedCardOptions) {
  const report = useContext(StagedCardsContext);
  const id = useId();
  const node = useRef<HTMLElement | null>(null);
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });
  useEffect(() => {
    if (!report || !dirty) return;
    report(id, {
      label,
      name,
      problem,
      needsSaved,
      node: () => node.current,
      target: () =>
        node.current?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled])'
        ) ?? null,
      save: () => latestSave.current(),
    });
    return () => report(id, null);
  }, [report, id, dirty, label, name, problem, needsSaved]);
  const cardRef = useCallback((element: HTMLElement | null) => {
    node.current = element;
  }, []);
  return { cardRef, inPanel: report !== null };
}
