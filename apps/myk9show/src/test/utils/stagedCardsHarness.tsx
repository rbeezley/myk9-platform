import type { ReactNode } from 'react';
import {
  blockedCard,
  inPageOrder,
  saveStagedCards,
  StagedCardsContext,
  useStagedCardList,
} from '@/components/panels/edit/stagedCards';

/**
 * Stands in for the Edit show panel around a single card (MYK9-3697): a Save Changes button that
 * is off with nothing staged, writes nothing while a card has a problem, and else writes every card.
 */
export function StagedCardsHarness({ children }: { children: ReactNode }) {
  const [cards, report] = useStagedCardList();
  return (
    <StagedCardsContext.Provider value={report}>
      {children}
      <button
        type="button"
        disabled={cards.length === 0}
        onClick={() => {
          if (!blockedCard(cards)) void saveStagedCards(inPageOrder(cards));
        }}
      >
        Save Changes
      </button>
    </StagedCardsContext.Provider>
  );
}
