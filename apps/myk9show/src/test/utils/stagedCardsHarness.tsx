import type { ReactNode } from 'react';
import {
  inPageOrder,
  saveStagedCards,
  StagedCardsContext,
  useStagedCardList,
} from '@/components/panels/edit/stagedCards';

/**
 * Stands in for the Edit show panel around a single card (MYK9-3697): a Save Changes button that
 * is off with nothing staged, holds back while a card has a problem, and writes every card.
 */
export function StagedCardsHarness({ children }: { children: ReactNode }) {
  const [cards, report] = useStagedCardList();
  const problems = cards.flatMap(card => (card.problem ? [card.problem] : []));
  return (
    <StagedCardsContext.Provider value={report}>
      {children}
      <button
        type="button"
        disabled={cards.length === 0 || problems.length > 0}
        onClick={() => void saveStagedCards(inPageOrder(cards))}
      >
        Save Changes
      </button>
    </StagedCardsContext.Provider>
  );
}
