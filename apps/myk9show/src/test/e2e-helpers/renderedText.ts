import type { Page } from '@playwright/test';

/**
 * MYK9-2415: what the guide check will compare guide quotes with, text the app really renders.
 * One record per screen: every visible text line plus the names a reader meets without text
 * (aria-label, title, placeholder, alt, input value of a button). Normalizing and matching
 * belong to the guide check, so the record stays raw and sorted.
 */

export interface ScreenText {
  /** Screen name, as the walk calls it (a route or a tab). */
  screen: string;
  /** Role the walk was signed in as. */
  role: string;
  lines: string[];
}

export interface RenderedTextRecord {
  version: 1;
  screens: ScreenText[];
}

/** Trim, drop empties and duplicates, sort: the record diffs cleanly between walks. */
export function cleanLines(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const line of raw) {
    const text = line.replace(/\s+/g, ' ').trim();
    if (text) seen.add(text);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** Replaces the screen's entry when the walk visits it again, so a retry never doubles it. */
export function upsertScreen(record: RenderedTextRecord, next: ScreenText): RenderedTextRecord {
  const rest = record.screens.filter(s => !(s.screen === next.screen && s.role === next.role));
  const screens = [...rest, { ...next, lines: cleanLines(next.lines) }].sort(
    (a, b) => a.role.localeCompare(b.role) || a.screen.localeCompare(b.screen)
  );
  return { version: 1, screens };
}

/** Visible text and names on the current page, for the walk to hand to `upsertScreen`. */
export async function readScreenLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const visible = (el: Element) => {
      const rect = (el as HTMLElement).getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !visible(parent)) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT)$/.test(parent.tagName)) continue;
      out.push(node.textContent ?? '');
    }
    for (const el of document.body.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
      if (!visible(el)) continue;
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
        const value = el.getAttribute(attr);
        if (value) out.push(value);
      }
    }
    return out;
  });
}
