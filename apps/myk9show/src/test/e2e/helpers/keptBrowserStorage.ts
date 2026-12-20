import type { Page } from '@playwright/test';

/**
 * Layout specs measure the screen of a secretary whose browser keeps the show data (an installed
 * app, or a browser that granted persistent storage), which is the normal case. A headless test
 * browser refuses persistent storage, so the app adds the "This browser may clear the show data"
 * notice (MYK9-3168) and every page sits a banner lower than a real secretary's. The notice has
 * its own unit test; call this before the first navigation so a layout spec measures the page
 * without it.
 */
export async function keepBrowserStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!navigator.storage) return;
    Object.defineProperty(navigator.storage, 'persisted', { value: async () => true });
    Object.defineProperty(navigator.storage, 'persist', { value: async () => true });
  });
}
