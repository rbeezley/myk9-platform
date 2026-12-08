import type { Frame, Page } from '@playwright/test';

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
export async function readScreenLines(page: Page | Frame, scope?: string): Promise<string[]> {
  const read = await page.evaluate(selector => {
    // With a scope (a dialog or sheet that is open) only its text counts, not the page behind it.
    const root = selector ? document.querySelector(selector) : document.body;
    if (!root) return { found: false, out: [] as string[] };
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
    // A phrase is the text of the smallest element whose children are all inline (a label with a
    // bold number in it stays whole). Single text nodes would split "5 classes assigned".
    const inlineLevel = (el: Element) => getComputedStyle(el).display.startsWith('inline');
    for (const el of root.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|SVG)$/i.test(el.tagName) || !visible(el)) continue;
      if (![...el.children].every(inlineLevel)) {
        // Mixed block children: text sitting directly in this element is still a phrase.
        for (const node of el.childNodes) {
          if (node.nodeType === Node.TEXT_NODE) out.push(node.textContent ?? '');
        }
        continue;
      }
      out.push(el.textContent ?? '');
    }
    for (const el of root.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
      if (!visible(el)) continue;
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
        const value = el.getAttribute(attr);
        if (value) out.push(value);
      }
    }
    return { found: true, out };
  }, scope ?? null);
  return linesFromRead(read, scope);
}

/**
 * A scope that matches nothing (the dialog never opened) is an error, never a read of the page
 * behind it: that text would be recorded under the dialog's name and could confirm a guide quote
 * the dialog does not show.
 */
export function linesFromRead(read: { found: boolean; out: string[] }, scope?: string): string[] {
  if (!read.found) throw new Error(`Nothing on the page matches the scope "${scope}"`);
  return read.out;
}

/**
 * Waits until the page has stopped changing: no loading text or busy marker, and the same
 * text on three reads in a row. Gives up after `timeoutMs` and returns what is there.
 */
export async function waitForScreenText(page: Page, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  let steady = 0;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => ({
      text: document.body.innerText,
      busy:
        document.querySelector(
          '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), .animate-pulse'
        ) !== null,
    }));
    const loading = /\bLoading\b|\bLoading…|Please wait/i.test(state.text);
    steady = !state.busy && !loading && state.text === last ? steady + 1 : 0;
    last = state.text;
    if (steady >= 3) return;
    await page.waitForTimeout(400);
  }
}
