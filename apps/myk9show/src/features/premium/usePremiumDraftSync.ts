import { useEffect, type MutableRefObject } from 'react';
import type { GeneratedPremium } from '@/types/premium-types';
import { isUneditedDraft, storeDraft, type PremiumDraftCache } from './premiumDraftCache';

interface EditorState {
  showId: string;
  original: GeneratedPremium | null;
  supplemental: GeneratedPremium['supplemental'] | null;
  narratives: GeneratedPremium['narratives'] | null;
  generationError: string | null;
  inkSaver: boolean;
}

/** MYK9-2236: keeps the premium editor's draft cache current. */
export function usePremiumDraftSync(cache: PremiumDraftCache | undefined, state: EditorState) {
  const { showId, original, supplemental, narratives, generationError, inkSaver } = state;

  useEffect(() => {
    if (!cache || !original || !supplemental || !narratives) return;
    storeDraft(cache, { showId, original, supplemental, narratives, generationError, inkSaver });
  }, [cache, showId, original, supplemental, narratives, generationError, inkSaver]);
}

/**
 * What the form is told. MYK9-2236: with a cache, an editor nobody is looking at keeps its draft,
 * so Save still asks about the edits. An unedited premium is released from the form, so a look at
 * it is not a change to save; it goes back when the secretary returns (MYK9-3657).
 */
export function usePremiumReport(
  cache: PremiumDraftCache | undefined,
  {
    onScreen,
    state: { supplemental, narratives, inkSaver },
    finalPremium,
    onPremiumChange,
    onInkSaverChange,
  }: {
    onScreen: boolean;
    state: Pick<EditorState, 'supplemental' | 'narratives' | 'inkSaver'>;
    finalPremium: GeneratedPremium | null;
    onPremiumChange: MutableRefObject<
      ((premium: GeneratedPremium | undefined) => void) | undefined
    >;
    onInkSaverChange: MutableRefObject<((inkSaver: boolean) => void) | undefined>;
  }
) {
  // Ticking ink saver is a choice to keep, like an edit.
  const held =
    !onScreen && !inkSaver && !!cache && isUneditedDraft(cache, supplemental, narratives);
  useEffect(() => {
    onPremiumChange.current?.(held ? undefined : (finalPremium ?? undefined));
  }, [finalPremium, held, onPremiumChange]);
  useEffect(() => {
    onInkSaverChange.current?.(held ? false : inkSaver);
  }, [inkSaver, held, onInkSaverChange]);
}
