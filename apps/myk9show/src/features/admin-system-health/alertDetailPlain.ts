/**
 * Plain-text helpers shared by the alert detail wording (MYK9-2538 PR 2b):
 * markup stripping, identifier removal, the length cap and money. Pure.
 */
import { formatCents } from '@/lib/format/cents';

/** Longest value a detail line renders before truncating at a word boundary. */
export const DETAIL_VALUE_MAX_CHARS = 240;

/**
 * Values can arrive as rendered markup (production alerts store serialized
 * HTML under an `html` key) or as nested objects. Show the sentence, never the
 * serialization, and never `[object Object]`.
 *
 * The tag pattern deliberately requires a letter after `<`, so prose such as
 * "cpu < 80 and mem > 90" survives while `<p>` / `</code>` / `<br/>` do not.
 */
export function toPlainText(value: unknown): string {
  let text: string;
  if (value !== null && typeof value === 'object') {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else {
    text = String(value);
  }

  return text
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const STRIPE_ID = '(?:pi|ch|tr|re|acct|evt|cs|po|py|in|sub|cus)_[A-Za-z0-9]{2,}';
const ID_ONLY = new RegExp(`^(?:${UUID}|${STRIPE_ID})$`, 'i');

/**
 * The value is nothing but one identifier. Only a key/value pair uses this (the
 * pair is left out); an id inside a sentence the server wrote is never removed.
 */
export function isIdValue(value: string): boolean {
  return ID_ONLY.test(value.trim());
}

/** Cut at a word boundary with an ellipsis once the text passes the cap. */
export function cap(text: string): string {
  if (text.length <= DETAIL_VALUE_MAX_CHARS) return text;
  const slice = text.slice(0, DETAIL_VALUE_MAX_CHARS);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > DETAIL_VALUE_MAX_CHARS / 2 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,;:]+$/, '')}…`;
}

/** A string value as capped plain text without identifiers, or null. */
export function proseOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = toPlainText(value);
  return text ? cap(text) : null;
}

/** Dollars with the minus in front of the sign: `-$2.50`, never `$-2.50`. */
export function formatMoney(cents: number): string {
  return cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents);
}
