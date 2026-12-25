import { create } from 'zustand';
import type { PremiumStyle } from '@/types/premium-types';

/**
 * A style just saved online, per show, until the synced show row carries it. Shared so every
 * place that names or draws the style agrees in the meantime.
 */
const useSavedStyleStore = create<{ byShowId: Record<string, PremiumStyle | undefined> }>()(() => ({
  byShowId: {},
}));

export const useSavedStyle = (showId: string): PremiumStyle | undefined =>
  useSavedStyleStore(state => state.byShowId[showId]);

export const setSavedStyle = (showId: string, style: PremiumStyle | undefined): void =>
  useSavedStyleStore.setState(state => ({ byShowId: { ...state.byShowId, [showId]: style } }));
