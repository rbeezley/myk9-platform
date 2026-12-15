import type { KeyboardEvent } from 'react';

/**
 * Enter and Space belong to a focused button (Close, All shortcuts, a phone group heading): kept
 * from cmdk, which would choose the selected row instead, and from the type-to-search redirect.
 */
export const keepActivationKeys = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
};
