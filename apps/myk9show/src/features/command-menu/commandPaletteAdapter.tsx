import type React from 'react';

/** A record row's shape before the launcher turns it into a row (`useCommandPaletteData`). */
export type CommandAction = {
  id: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  action: () => void;
  keywords?: string[];
  category: 'navigation' | 'data' | 'actions';
  shortcut?: string;
};
